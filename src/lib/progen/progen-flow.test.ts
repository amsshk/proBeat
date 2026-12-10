// Hosted proGen Flow: sign-in edge, plan gate, per-customer data and the proGen provider.
// Each test file runs in its own process, so hosted mode is switched on before any import.
import assert from 'node:assert/strict';
import test from 'node:test';

const USER = 'd32721e7-822f-405e-8bc0-adbf8af9a705';
const OTHER = '11111111-2222-4333-8444-555555555555';
Object.assign(process.env, {
  PROGEN_FLOW: '1',
  PROGEN_FLOW_PUBLIC_ORIGIN: 'https://flow.preview.progen.test',
  PROGEN_PUBLIC_ORIGIN: 'https://preview.progen.test',
  PROGEN_API_ORIGIN: 'https://preview.progen.test:8443',
  PROGEN_FLOW_SERVICE_KEY: 's'.repeat(40),
  PROGEN_FLOW_COOKIE_KEY: 'c'.repeat(40),
  PROGEN_FLOW_MOCK_MEDIA: '1',
  BEATDESIGN_DATA_DIR: '/data/flow',
});

const { createFlowSessionCookie, readFlowSession, FLOW_SESSION_SECONDS } = await import('./flow-session');
const { gateFlowRequest } = await import('./flow-gate');
const { runAsFlowUser } = await import('./flow-user');
const { isTrustedWorkspaceHost } = await import('../trusted-workspace-host');
const { getBeatDesignDataRoot, getBeatDesignDatabaseUrl } = await import('../../config/data-root');
const { isApprovedProgenMediaUrl } = await import('./progen-media-url');
const { toProgenRequest } = await import('../../core/adapters/progen-adapter');
const { ACTIVE_GENERATION_PROVIDER_ID } = await import('../../config/generation-providers');
const { getWorkspaceEffectRegistryEntriesByType } = await import('../../core/effects/effect-registry');

const KEY = 'c'.repeat(40);
const cookieFor = (user: string) => createFlowSessionCookie(KEY, user).split(';')[0];

type Account = { user_id: string; plan_id: string | null; plan_name: string | null; allowed: boolean; credits_available: number };
const account = (user: string, plan: string | null): Account => ({
  user_id: user,
  plan_id: plan,
  plan_name: plan === 'ultra_plus' ? 'Ultra+' : plan ? plan[0].toUpperCase() + plan.slice(1) : null,
  allowed: plan === 'max' || plan === 'ultra' || plan === 'ultra_plus',
  credits_available: 22000,
});

/** Stands in for proGen's /api/flow bridge and records what Flow sent. */
function fakeProgen(plans: Record<string, string | null>, tickets: Record<string, string> = {}) {
  const calls: Array<{ url: string; headers: Headers; body: unknown }> = [];
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    const url = String(input);
    const headers = new Headers(init?.headers);
    const body = init?.body ? JSON.parse(String(init.body)) : undefined;
    calls.push({ url, headers, body });
    if (headers.get('authorization') !== `Bearer ${'s'.repeat(40)}`) return Response.json({ error: 'unauthorised' }, { status: 401 });
    if (url.endsWith('/api/flow/redeem')) {
      const user = tickets[(body as { ticket: string }).ticket];
      if (!user) return Response.json({ error: 'ticket invalid, used or expired' }, { status: 403 });
      delete tickets[(body as { ticket: string }).ticket];
      return Response.json(account(user, plans[user] ?? null));
    }
    if (url.endsWith('/api/flow/account')) {
      const user = headers.get('x-progen-user')!;
      return Response.json(account(user, plans[user] ?? null));
    }
    return Response.json({ error: 'not found' }, { status: 404 });
  }) as typeof fetch;
  return calls;
}

const page = (path: string, init: RequestInit = {}) =>
  new Request(`https://flow.preview.progen.test${path}`, { ...init, headers: { 'sec-fetch-mode': 'navigate', accept: 'text/html', ...init.headers } });

test('session cookie: signed, host-only, expiring, single', () => {
  const set = createFlowSessionCookie(KEY, USER);
  assert.match(set, /^__Host-progen_flow=/);
  assert.match(set, /; Path=\/; Max-Age=\d+; HttpOnly; Secure; SameSite=Lax$/);
  const cookie = cookieFor(USER);
  assert.equal(readFlowSession(KEY, cookie), USER);
  assert.equal(readFlowSession('x'.repeat(40), cookie), null, 'other key');
  assert.equal(readFlowSession(KEY, cookie.replace(USER, OTHER)), null, 'user swapped');
  assert.equal(readFlowSession(KEY, `${cookie}; ${cookieFor(OTHER)}`), null, 'two cookies');
  assert.equal(readFlowSession(KEY, cookie, Date.now() + (FLOW_SESSION_SECONDS + 1) * 1000), null, 'expired');
  assert.equal(readFlowSession(KEY, null), null);
});

test('signed out: pages go back to proGen /flow, API calls get 401', async () => {
  fakeProgen({});
  const nav = await gateFlowRequest(page('/projects'));
  assert.ok('response' in nav);
  assert.equal(nav.response.status, 303);
  assert.equal(nav.response.headers.get('location'), 'https://preview.progen.test/flow');
  const api = await gateFlowRequest(new Request('https://flow.preview.progen.test/api/app/projects'));
  assert.ok('response' in api);
  assert.equal(api.response.status, 401);
});

test('ticket sign-in: Ultra gets a session, a reused ticket gets the expired page', async () => {
  const calls = fakeProgen({ [USER]: 'ultra' }, { T1: USER });
  const form = (ticket: string) => page('/progen/enter', {
    method: 'POST',
    body: new URLSearchParams({ ticket }),
    headers: { 'content-type': 'application/x-www-form-urlencoded', 'content-length': String(`ticket=${ticket}`.length) },
  });
  const first = await gateFlowRequest(form('T1'));
  assert.ok('response' in first);
  assert.equal(first.response.status, 303);
  assert.equal(first.response.headers.get('location'), '/');
  assert.equal(readFlowSession(KEY, first.response.headers.get('set-cookie')!.split(';')[0]), USER);
  assert.equal(calls[0].headers.get('x-progen-user'), null, 'the ticket, not Flow, names the customer');
  const again = await gateFlowRequest(form('T1'));
  assert.ok('response' in again);
  assert.equal(again.response.status, 403);
  assert.match(await again.response.text(), /That link has expired/);
});

test('plan gate: Max, Ultra and Ultra+ pass, every other plan gets the upgrade prompt', async () => {
  for (const [plan, allowed] of [['ultra', true], ['ultra_plus', true], ['max', true], ['pro', false], ['starter', false], ['flex', false], [null, false]] as const) {
    const user = plan === 'ultra' ? USER : plan === 'ultra_plus' ? OTHER : `aaaaaaaa-0000-4000-8000-${String(plan ?? 'none').padEnd(12, '0').slice(0, 12).replace(/[^0-9a-f]/g, '0')}`;
    fakeProgen({ [user]: plan });
    const result = await gateFlowRequest(page('/canvas', { headers: { cookie: cookieFor(user) } }));
    if (allowed) {
      assert.deepEqual(result, { userId: user }, String(plan));
    } else {
      assert.ok('response' in result, String(plan));
      assert.equal(result.response.status, 403);
      const html = await result.response.text();
      assert.match(html, /Flow is included with Max, Ultra and Ultra\+/);
      assert.match(html, /href="https:\/\/preview\.progen\.test\/account\/billing"/);
      const api = await gateFlowRequest(new Request('https://flow.preview.progen.test/api/app/projects', { headers: { cookie: cookieFor(user) } }));
      assert.ok('response' in api);
      assert.equal((await api.response.json()).code, 'PROGEN_PLAN_REQUIRED');
    }
  }
});

test('hosted Flow trusts only its public origin', () => {
  assert.equal(isTrustedWorkspaceHost(new Request('https://flow.preview.progen.test/api/x', { headers: { host: 'flow.preview.progen.test' } })), true);
  assert.equal(isTrustedWorkspaceHost(new Request('http://localhost:3020/api/x', { headers: { host: 'localhost:3020' } })), false);
  assert.equal(isTrustedWorkspaceHost(new Request('https://evil.example/api/x', { headers: { host: 'evil.example' } })), false);
});

test('each customer has their own data folder, and data access fails without one', () => {
  assert.throws(() => getBeatDesignDataRoot(), /No proGen Flow customer/);
  assert.throws(() => getBeatDesignDatabaseUrl(), /No proGen Flow customer/);
  runAsFlowUser({ userId: USER }, () => {
    assert.equal(getBeatDesignDataRoot(), `/data/flow/users/${USER}`);
    assert.equal(getBeatDesignDatabaseUrl(), `file:/data/flow/users/${USER}/local.db`);
  });
  runAsFlowUser({ userId: OTHER }, () => assert.equal(getBeatDesignDataRoot(), `/data/flow/users/${OTHER}`));
});

test('proGen is the only provider, with three models (image, video, dub) and no third-party names', () => {
  assert.equal(ACTIVE_GENERATION_PROVIDER_ID, 'progen');
  assert.deepEqual(getWorkspaceEffectRegistryEntriesByType('ai-image').map((e) => e.name), ['proGen Image']);
  assert.deepEqual(getWorkspaceEffectRegistryEntriesByType('ai-video').map((e) => e.name), ['proGen Video', 'proGen Dub']);
});

test('Flow settings map onto a proGen request', () => {
  assert.deepEqual(toProgenRequest({ prompt: ' a red shoe ', aspect_ratio: '9:16', wmDuration: '10s', wmOutputQuality: '1080p' }, 'video'),
    { prompt: 'a red shoe', media: 'video', aspect: '9:16', seconds: 10, quality: 'hd' });
  assert.deepEqual(toProgenRequest({ prompt: 'logo', aspect_ratio: '21:9' }, 'image'), { prompt: 'logo', media: 'image', aspect: '1:1' });
  assert.throws(() => toProgenRequest({ prompt: '  ' }, 'image'), /Write a prompt/);
});

test('only proGen media hosts and preview placeholders are saved into projects', () => {
  process.env.PROGEN_FLOW_MEDIA_HOSTS = 'media.progen.example';
  assert.equal(isApprovedProgenMediaUrl('https://media.progen.example/a.mp4'), true);
  assert.equal(isApprovedProgenMediaUrl('http://media.progen.example/a.mp4'), false);
  assert.equal(isApprovedProgenMediaUrl('https://evil.example/a.mp4'), false);
  assert.equal(isApprovedProgenMediaUrl('data:image/png;base64,iVBORw0KGgo='), true);
  assert.equal(isApprovedProgenMediaUrl('data:text/html;base64,PHNjcmlwdD4='), false);
  process.env.PROGEN_FLOW_MOCK_MEDIA = '0';
  assert.equal(isApprovedProgenMediaUrl('data:image/png;base64,iVBORw0KGgo='), false);
  process.env.PROGEN_FLOW_MOCK_MEDIA = '1';
});

const { planClips, progenPriceKey, parseSteps, clipPrompt } = await import('./progen-pricing');
const { attachShownPrice, rememberShownPrice } = await import('./shown-price');
const { encodeTask, decodeTask } = await import('../../core/adapters/progen-adapter');
const { assertProgenPrice, ProgenPriceError } = await import('./progen-quote');

test('long videos are chained 15 s clips; shorter ones are one clip', () => {
  assert.deepEqual(planClips(5), [5]);
  assert.deepEqual(planClips(15), [15]);
  assert.deepEqual(planClips(30), [15, 15]);
  assert.deepEqual(planClips(45), [15, 15, 15]);
  assert.deepEqual(planClips(60), [15, 15, 15, 15]);
});

test('reference image becomes the first frame; proGen Image stays prompt-only', () => {
  assert.equal(toProgenRequest({ prompt: 'p', image_urls: ['https://r.example/a.png'] }, 'video').image_url, 'https://r.example/a.png');
  assert.equal('image_url' in toProgenRequest({ prompt: 'p', image_urls: ['https://r.example/a.png'] }, 'image'), false);
});

test('the price the customer saw goes with Generate, keyed on what changes the price', () => {
  const key = progenPriceKey({ modelId: 'progen-video', duration: '30s', outputQuality: '720p', hasReference: true });
  rememberShownPrice(key, 284);
  const request = { modelId: 'progen-video', references: [{ assetId: 'a' }], parameters: { wmDuration: '30s', wmOutputQuality: '720p', aspect_ratio: '9:16' } as Record<string, unknown> };
  attachShownPrice(request);
  assert.equal(request.parameters.progenMaxCredits, 284);
  const other = { modelId: 'progen-video', references: [], parameters: { wmDuration: '10s', wmOutputQuality: '720p' } as Record<string, unknown> };
  attachShownPrice(other);
  assert.equal(other.parameters.progenMaxCredits, undefined, 'no price shown for these settings, so none is sent');
});

test('precheck refuses a missing price and a price that went up', async () => {
  globalThis.fetch = (async (input: string | URL | Request) =>
    String(input).endsWith('/api/flow/quote') ? Response.json({ credits: 142 }) : Response.json({}, { status: 404 })) as typeof fetch;
  await assert.rejects(assertProgenPrice(USER, 'progen-video', { prompt: 'p', wmDuration: '30s' }), (e: unknown) => e instanceof ProgenPriceError && e.status === 400);
  await assert.rejects(assertProgenPrice(USER, 'progen-video', { prompt: 'p', wmDuration: '30s', progenMaxCredits: 283 }),
    (e: unknown) => e instanceof ProgenPriceError && e.status === 409 && /284 credits/.test(e.message));
  assert.equal((await assertProgenPrice(USER, 'progen-video', { prompt: 'p', wmDuration: '30s', progenMaxCredits: 284 })).credits, 284);
});

test('a chain keeps its state in the task id', () => {
  const task = { v: 1 as const, seed: '0bc4733a-9f80-489f-b8be-32e6bff43c13', media: 'video' as const, base: { prompt: 'Ünïcode “quotes”', media: 'video' as const, aspect: '9:16' as const, seconds: 15 },
    clips: [15, 15], credits: [142, 142], workflows: ['gen-a'], done: [] };
  const id = encodeTask(task);
  assert.match(id, /^progen:[A-Za-z0-9_-]+$/);
  assert.deepEqual(decodeTask(id), task);
  assert.equal(decodeTask('gen-old-style'), null);
  const { seed: _seed, ...unseeded } = task;
  assert.equal(decodeTask(encodeTask(unseeded as never)), null, 'a chain from before clip starts were recorded is never resumed');
});

test('stitched chains are saved only from the customer folder, by exact name', () => {
  assert.equal(isApprovedProgenMediaUrl('progen-local:stitched-0bc4733a-9f80-489f-b8be-32e6bff43c13.mp4'), true);
  assert.equal(isApprovedProgenMediaUrl('progen-local:../../etc/passwd'), false);
  assert.equal(isApprovedProgenMediaUrl('progen-local:clip-0bc4733a-9f80-489f-b8be-32e6bff43c13.mp4'), false);
});

test('brief and steps: one clip per step when the length splits evenly into 3-15 s clips', () => {
  const p = 'Brief: perfume, gold.\n1. Cap macro.\n2) Swirl\n   slowly.\nShot 3: Hero.';
  assert.deepEqual(parseSteps(p), { brief: 'perfume, gold.', steps: ['Cap macro.', 'Swirl slowly.', 'Hero.'] });
  assert.deepEqual(parseSteps('one line'), { brief: 'one line', steps: [] });
  assert.deepEqual(parseSteps('Intro\n1. only one step'), { brief: 'Intro\n1. only one step', steps: [] });
  assert.deepEqual(planClips(30, 6), [5, 5, 5, 5, 5, 5]);
  assert.deepEqual(planClips(20, 4), [5, 5, 5, 5]);
  assert.deepEqual(planClips(15, 3), [5, 5, 5]);
  assert.deepEqual(planClips(30, 4), [15, 15], 'steps that do not split evenly fall back');
  assert.deepEqual(planClips(60, 2), [15, 15, 15, 15], '30 s steps are too long for one clip');
  assert.deepEqual(planClips(20), [15, 5], 'no clip runs past 15 s');
  assert.equal(clipPrompt(p, 1, 3), 'perfume, gold. Swirl slowly.');
  assert.equal(clipPrompt(p, 0, 1), p.trim(), 'a single clip keeps the whole prompt');
  assert.notEqual(progenPriceKey({ modelId: 'progen-video', duration: '30s', hasReference: false, steps: 6 }),
    progenPriceKey({ modelId: 'progen-video', duration: '30s', hasReference: false }));
});

test('Flow lives inside proGen: a tab of its own goes back to proGen /flow, signed in or not; files still open', async () => {
  fakeProgen({ [USER]: 'max' });
  const tab = (path: string, cookie?: string) =>
    page(path, { headers: { 'sec-fetch-dest': 'document', ...(cookie ? { cookie } : {}) } });
  for (const cookie of [undefined, cookieFor(USER)]) {
    for (const path of ['/', '/projects', '/canvas/p1']) {
      const r = await gateFlowRequest(tab(path, cookie));
      assert.ok('response' in r, path);
      assert.equal(r.response.status, 303);
      assert.equal(r.response.headers.get('location'), 'https://preview.progen.test/flow');
    }
  }
  const file = await gateFlowRequest(tab('/api/app/projects/p1/assets/a1', cookieFor(USER)));
  assert.ok(!('response' in file) || file.response.status !== 303, 'a file opened in a new tab is not redirected');
  const framed = await gateFlowRequest(page('/projects', { headers: { 'sec-fetch-dest': 'iframe', cookie: cookieFor(USER) } }));
  assert.ok(!('response' in framed), 'inside the proGen frame the workspace is served');
});

test('signed out inside the proGen frame: a page with a link back, which only proGen may frame', async () => {
  fakeProgen({});
  const r = await gateFlowRequest(page('/projects', { headers: { 'sec-fetch-dest': 'iframe' } }));
  assert.ok('response' in r);
  assert.equal(r.response.status, 401);
  const csp = r.response.headers.get('content-security-policy') ?? '';
  assert.match(csp, /frame-ancestors https:\/\/preview\.progen\.test(;|$)/);
  assert.doesNotMatch(csp, /frame-ancestors 'none'/);
  const html = await r.response.text();
  assert.match(html, /<base target="_top">/);
  assert.match(html, /href="https:\/\/preview\.progen\.test\/flow"/);
});
