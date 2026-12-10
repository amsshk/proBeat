// proGen Dub in Flow: the request sent to proGen, the price rule (pay for the video's
// actual length, never more than shown) and the refusals that cost nothing.
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const USER = '5b0c6a1e-4f1d-4c55-9a6e-0b7a3e2f9d11';
Object.assign(process.env, {
  PROGEN_FLOW: '1',
  PROGEN_FLOW_PUBLIC_ORIGIN: 'https://flow.preview.progen.test',
  PROGEN_PUBLIC_ORIGIN: 'https://preview.progen.test',
  PROGEN_API_ORIGIN: 'https://preview.progen.test:8443',
  PROGEN_FLOW_SERVICE_KEY: 's'.repeat(40),
  PROGEN_FLOW_COOKIE_KEY: 'c'.repeat(40),
  PROGEN_FLOW_MOCK_MEDIA: '1',
  BEATDESIGN_DATA_DIR: mkdtempSync(join(tmpdir(), 'progen-dub-test-')),
});

const { ProgenAdapter, decodeTask } = await import('../../core/adapters/progen-adapter');
const { runAsFlowUser } = await import('./flow-user');
const { toDubRequest } = await import('./progen-dub');
const { quoteProgen } = await import('./progen-quote');
const { progenPriceKey } = await import('./progen-pricing');

const SOURCE = `https://reference.invalid/dub-sources/${USER}/${'a'.repeat(64)}.mp4`;
const dubs: Array<Record<string, unknown>> = [];
const quotes: number[] = [];
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const path = new URL(String(input)).pathname;
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
  if (path === '/api/flow/dub/quote') {
    quotes.push(body.seconds);
    return Response.json({ credits: Math.ceil(body.seconds * 19.8), held: 0 });
  }
  if (path === '/api/flow/dub') {
    dubs.push(body);
    return Response.json({ workflow_id: `gen-${USER}-${String(dubs.length).padStart(32, '0')}` });
  }
  if (path.startsWith('/api/flow/status/')) return Response.json({ stage: 'done', pct: 100 });
  if (path.startsWith('/api/flow/result/')) return Response.json({ simulated: true, asset_url: null });
  return Response.json({ error: 'unexpected' }, { status: 500 });
}) as typeof fetch;

const adapter = () => new ProgenAdapter({ id: 2003, model: 'progen-dub', type: 1 } as never);
const settings = (extra: Record<string, unknown> = {}) => ({ video_urls: [SOURCE], language: 'es', sourceVideoDurationSeconds: 14.6, ...extra });

test('settings to a dub request: video, language, whole seconds', () => {
  assert.deepEqual(toDubRequest(settings()), { video_url: SOURCE, language: 'es', seconds: 15 });
  assert.throws(() => toDubRequest(settings({ video_urls: [] })), /video to dub/);
  assert.throws(() => toDubRequest(settings({ language: 'xx' })), /language/);
  assert.throws(() => toDubRequest(settings({ sourceVideoDurationSeconds: 5 })), /8 to 50 seconds/);
  assert.throws(() => toDubRequest(settings({ sourceVideoDurationSeconds: 61 })), /8 to 50 seconds/);
  assert.throws(() => toDubRequest(settings({ sourceVideoDurationSeconds: undefined })), /length/);
});

test('price shown before Generate is for the longest video; one key for every dub', async () => {
  await runAsFlowUser({ userId: USER }, async () => {
    const q = await quoteProgen(USER, 'progen-dub', {});
    assert.equal(q.credits, 990);
    assert.equal(quotes.at(-1), 50);
  });
  assert.equal(progenPriceKey({ modelId: 'progen-dub', duration: '5s', hasReference: true }), 'progen-dub');
});

test('dub: charged for the real length, started once, result comes back', async () => {
  await runAsFlowUser({ userId: USER }, async () => {
    const created = await adapter().createGeneration(settings({ progenMaxCredits: 990 }));
    assert.equal(created.status, 'processing');
    assert.equal((created.output as { credits: number }).credits, 297, '15 s, not the 50 s shown');
    assert.equal(dubs.length, 1);
    const sent = dubs[0];
    const taskId = (created.output as { taskId: string }).taskId;
    assert.deepEqual(
      { url: sent.video_url, lang: sent.language, s: sent.seconds, max: sent.max_token_spend, token: sent.request_token },
      { url: SOURCE, lang: 'es', s: 15, max: 297, token: `flow-${decodeTask(taskId)!.seed}-0` }
    );
    const done = await adapter().checkStatus(taskId);
    assert.equal(done.status, 'succeeded');
    assert.equal(dubs.length, 1, 'polling never starts another dub');
  });
});

test('refusals before anything is charged', async () => {
  await runAsFlowUser({ userId: USER }, async () => {
    const before = dubs.length;
    const noPrice = await adapter().createGeneration(settings());
    assert.equal(noPrice.status, 'failed');
    const cheaper = await adapter().createGeneration(settings({ progenMaxCredits: 100 }));
    assert.equal(cheaper.status, 'failed');
    assert.match(cheaper.error ?? '', /297 credits/);
    const short = await adapter().createGeneration(settings({ progenMaxCredits: 990, sourceVideoDurationSeconds: 4 }));
    assert.match(short.error ?? '', /8 to 50 seconds/);
    assert.equal(dubs.length, before, 'nothing started');
  });
});

test('the dub model takes one source video, no prompt', async () => {
  const { WORKSPACE_MEDIA_SCHEMAS } = await import('../../core/effects/workspace-media');
  const schema = (WORKSPACE_MEDIA_SCHEMAS as Record<string, { video: { max: number; slots: Array<{ kind: string }> }; image: { max: number } }>)['progen-dub'];
  assert.equal(schema.video.max, 1);
  assert.equal(schema.video.slots[0].kind, 'source-video');
  assert.equal(schema.image.max, 0);
  const { getGenerationPromptConstraints } = await import('../../core/effects/validation');
  assert.equal(getGenerationPromptConstraints({ modelId: 'progen-dub' }).required, false);
});
