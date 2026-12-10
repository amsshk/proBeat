// A 30 s Flow video is two 15 s clips. Each clip must start exactly once, even
// when a poll repeats with an old task id (the bug that started a new clip on
// every poll in the first preview run).
import assert from 'node:assert/strict';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';

const USER = 'd32721e7-822f-405e-8bc0-adbf8af9a705';
Object.assign(process.env, {
  PROGEN_FLOW: '1',
  PROGEN_FLOW_PUBLIC_ORIGIN: 'https://flow.preview.progen.test',
  PROGEN_PUBLIC_ORIGIN: 'https://preview.progen.test',
  PROGEN_API_ORIGIN: 'https://preview.progen.test:8443',
  PROGEN_FLOW_SERVICE_KEY: 's'.repeat(40),
  PROGEN_FLOW_COOKIE_KEY: 'c'.repeat(40),
  PROGEN_FLOW_MOCK_MEDIA: '1',
  BEATDESIGN_DATA_DIR: mkdtempSync(join(tmpdir(), 'progen-chain-test-')),
});

const { ProgenAdapter, decodeTask } = await import('../../core/adapters/progen-adapter');
const { runAsFlowUser } = await import('./flow-user');

const starts: Array<{ token: string; image_url?: string; max: number; prompt?: string; seconds?: number }> = [];
const quotes: Array<{ prompt: string; seconds?: number }> = [];
globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
  const path = new URL(String(input)).pathname;
  const body = typeof init?.body === 'string' ? JSON.parse(init.body) : {};
  if (path === '/api/flow/quote') {
    quotes.push({ prompt: body.prompt, seconds: body.seconds });
    return Response.json({ credits: body.seconds === 5 ? 76 : 424 });
  }
  if (path === '/api/flow/generate') {
    starts.push({ token: body.request_token, image_url: body.image_url, max: body.max_token_spend, prompt: body.prompt, seconds: body.seconds });
    return Response.json({ workflow_id: `gen-${USER}-${String(starts.length).padStart(32, '0')}` });
  }
  if (path === '/api/flow/reference') return Response.json({ image_url: 'https://reference.invalid/last-frame.png' });
  if (path.startsWith('/api/flow/status/')) return Response.json({ stage: 'done', pct: 100 });
  if (path.startsWith('/api/flow/result/')) return Response.json({ simulated: true, asset_url: null });
  return Response.json({ error: 'unexpected' }, { status: 500 });
}) as typeof fetch;

test('30 s video: two clips, each started once, stitched, priced as the sum', { timeout: 120_000 }, async () => {
  await runAsFlowUser({ userId: USER }, async () => {
    const adapter = new ProgenAdapter({ id: 2002, model: 'progen-video', type: 1 } as never);
    const created = await adapter.createGeneration({ prompt: 'neon street', wmDuration: '30s', wmOutputQuality: '720p', progenMaxCredits: 848 });
    assert.equal(created.status, 'processing');
    assert.equal((created.output as { credits: number }).credits, 848);
    const firstId = (created.output as { taskId: string }).taskId;

    const second = await adapter.checkStatus(firstId);
    assert.equal(second.status, 'processing');
    const secondId = (second.output as { taskId: string }).taskId;
    assert.equal(starts.length, 2);
    assert.equal(starts[1].image_url, 'https://reference.invalid/last-frame.png', 'clip 2 starts from clip 1’s last frame');

    // The old task id again (a repeated or stale poll): no third clip.
    for (let i = 0; i < 3; i++) await adapter.checkStatus(firstId);
    assert.equal(starts.length, 2, 'a repeated poll must not start another clip');

    const done = await adapter.checkStatus(secondId);
    assert.equal(done.status, 'succeeded');
    assert.match((done.output as { result_url: string }).result_url, /^progen-local:stitched-[0-9a-f-]{36}\.mp4$/);
    assert.deepEqual(starts.map((s) => s.max), [424, 424]);
    const seed = decodeTask(secondId)!.seed;
    assert.deepEqual(starts.map((s) => s.token), [`flow-${seed}-0`, `flow-${seed}-1`]);
    const { readdirSync } = await import('node:fs');
    const left = readdirSync(join(process.env.BEATDESIGN_DATA_DIR!, 'users', USER, 'progen-chain'));
    assert.deepEqual(left.filter((f) => !f.startsWith('stitched-')), [], 'no clips or start records left behind');
  });
});

test('a price that went up after the customer saw it is refused before anything starts', async () => {
  await runAsFlowUser({ userId: USER }, async () => {
    const before = starts.length;
    const adapter = new ProgenAdapter({ id: 2002, model: 'progen-video', type: 1 } as never);
    const result = await adapter.createGeneration({ prompt: 'p', wmDuration: '30s', progenMaxCredits: 800 });
    assert.equal(result.status, 'failed');
    assert.match(result.error ?? '', /848 credits/);
    assert.equal(starts.length, before);
  });
});

test('a brief with 6 steps at 30 s: six 5 s clips, each with its own step, stitched', { timeout: 120_000 }, async () => {
  await runAsFlowUser({ userId: USER }, async () => {
    starts.length = 0;
    const prompt = 'Brief: a crystal perfume bottle, gold and black.\n1. Macro of the cap.\n2. Liquid swirls.\n3. Bottle turns.\n4. Petals fall.\n5. Light sweeps.\n6. Hero shot.';
    const adapter = new ProgenAdapter({ id: 2002, model: 'progen-video', type: 1 } as never);
    const created = await adapter.createGeneration({ prompt, wmDuration: '30s', wmOutputQuality: '720p', progenMaxCredits: 456 });
    assert.equal(created.status, 'processing', created.error);
    assert.equal((created.output as { credits: number }).credits, 456, '6 x 76');
    let id = (created.output as { taskId: string }).taskId;
    let last = created;
    for (let i = 0; i < 12 && last.status === 'processing'; i++) {
      last = await adapter.checkStatus(id);
      id = (last.output as { taskId?: string } | undefined)?.taskId ?? id;
    }
    assert.equal(last.status, 'succeeded', last.error);
    assert.equal(starts.length, 6);
    assert.deepEqual(starts.map((s) => s.seconds), [5, 5, 5, 5, 5, 5]);
    assert.equal(starts[0].prompt, 'a crystal perfume bottle, gold and black. Macro of the cap.');
    assert.equal(starts[5].prompt, 'a crystal perfume bottle, gold and black. Hero shot.');
    assert.equal(starts[0].image_url, undefined);
    assert.ok(starts.slice(1).every((s) => s.image_url === 'https://reference.invalid/last-frame.png'));
    assert.equal((last.output as { clips: number }).clips, 6);
  });
});
