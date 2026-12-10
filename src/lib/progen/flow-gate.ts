import { getProgenFlowConfig } from './flow-config';
import { clearFlowSessionCookie, createFlowSessionCookie, readFlowSession } from './flow-session';
import { expiredPage, sessionEndedPage, unavailablePage, upgradePage } from './flow-pages';
import { flowExamples } from './progen-examples';
import {
  getProgenAccount,
  progenService,
  ProgenServiceError,
  rememberProgenAccount,
  type ProgenAccount,
} from './progen-service';

export type FlowGateResult = { response: Response } | { userId: string };

const json = (status: number, body: unknown, headers: Record<string, string> = {}) =>
  Response.json(body, { status, headers: { 'cache-control': 'no-store', ...headers } });

const wantsPage = (request: Request) =>
  (request.method === 'GET' || request.method === 'HEAD') &&
  (request.headers.get('sec-fetch-mode') === 'navigate' || (request.headers.get('accept') ?? '').includes('text/html'));

const DIRECT_OK = ['/api/', '/assets/', '/progen/'];

/** A page navigation in a browser tab of its own (not in proGen's frame, not a file). */
export const opensTopLevelPage = (request: Request, pathname: string) =>
  (request.method === 'GET' || request.method === 'HEAD') &&
  request.headers.get('sec-fetch-dest') === 'document' &&
  !DIRECT_OK.some((prefix) => pathname.startsWith(prefix));

async function enter(request: Request): Promise<Response> {
  const cfg = getProgenFlowConfig();
  if (request.method !== 'POST') return Response.redirect(`${cfg.progenOrigin}/flow`, 303);
  const length = Number(request.headers.get('content-length') ?? '0');
  if (!(length > 0 && length <= 2048)) return expiredPage(cfg.progenOrigin);
  let ticket: unknown;
  try {
    ticket = (await request.formData()).get('ticket');
  } catch {
    return expiredPage(cfg.progenOrigin);
  }
  if (typeof ticket !== 'string' || !ticket) return expiredPage(cfg.progenOrigin);
  let account: ProgenAccount;
  try {
    account = await progenService<ProgenAccount>('redeem', { method: 'POST', body: { ticket } });
  } catch (error) {
    if (error instanceof ProgenServiceError && error.status === 403) return expiredPage(cfg.progenOrigin);
    return unavailablePage(cfg.progenOrigin);
  }
  rememberProgenAccount(account);
  if (!account.allowed) return upgradePage(cfg.progenOrigin, account.plan_name, await flowExamples(account.user_id));
  return new Response(null, {
    status: 303,
    headers: { location: '/', 'set-cookie': createFlowSessionCookie(cfg.cookieKey, account.user_id), 'cache-control': 'no-store' },
  });
}

/**
 * Every hosted-Flow request passes here first. Returns either a finished response
 * (sign-in, upgrade prompt, refusal) or the proGen customer the request runs as.
 */
export async function gateFlowRequest(request: Request): Promise<FlowGateResult> {
  const cfg = getProgenFlowConfig();
  const { pathname } = new URL(request.url);
  if (pathname === '/progen/enter') return { response: await enter(request) };

  // Flow lives inside gen.ezdevsoft.net/flow (a frame under the proGen nav). Opening a Flow page
  // directly in a tab goes back there, signed in or not; files opened in a new tab still work.
  if (opensTopLevelPage(request, pathname)) return { response: Response.redirect(`${cfg.progenOrigin}/flow`, 303) };

  const userId = readFlowSession(cfg.cookieKey, request.headers.get('cookie'));
  if (pathname === '/progen/signout') {
    if (request.method !== 'POST' || request.headers.get('sec-fetch-site') === 'cross-site') return { response: json(405, { error: 'Use the Sign out button.' }) };
    return { response: new Response(null, { status: 303, headers: { location: `${cfg.progenOrigin}/home`, 'set-cookie': clearFlowSessionCookie() } }) };
  }
  if (!userId) {
    return {
      response: wantsPage(request)
        ? request.headers.get('sec-fetch-dest') === 'iframe'
          ? sessionEndedPage(cfg.progenOrigin)
          : Response.redirect(`${cfg.progenOrigin}/flow`, 303)
        : json(401, { error: 'Sign in to proGen to use Flow.' }),
    };
  }

  let account: ProgenAccount;
  try {
    account = await getProgenAccount(userId);
  } catch {
    return { response: wantsPage(request) ? unavailablePage(cfg.progenOrigin) : json(503, { error: 'Flow can’t reach proGen right now.' }) };
  }
  if (!account.allowed) {
    return {
      response: wantsPage(request)
        ? upgradePage(cfg.progenOrigin, account.plan_name, await flowExamples(userId))
        : json(403, { error: 'Flow is included with Max, Ultra and Ultra+.', code: 'PROGEN_PLAN_REQUIRED' }),
    };
  }
  if (pathname === '/progen/quote') {
    // The price shown before Generate. Read-only; proGen decides the number.
    const query = new URL(request.url).searchParams;
    try {
      const { quoteProgen } = await import('./progen-quote');
      const quote = await quoteProgen(userId, query.get('model') ?? '', {
        aspect_ratio: query.get('aspect') ?? undefined,
        wmDuration: query.get('duration') ?? undefined,
        wmOutputQuality: query.get('quality') ?? undefined,
        progenSteps: Math.min(Math.max(Number.parseInt(query.get('steps') ?? '0', 10) || 0, 0), 12),
        ...(query.get('ref') === '1' ? { image_urls: ['https://reference.invalid/quote.png'] } : {}),
      });
      return { response: json(200, quote) };
    } catch (error) {
      return { response: json(error instanceof ProgenServiceError ? 502 : 400, { error: error instanceof Error ? error.message : 'No price.' }) };
    }
  }
  if (pathname === '/progen/examples') {
    return { response: json(200, { examples: await flowExamples(userId) }) };
  }
  if (pathname === '/progen/me') {
    return {
      response: json(200, {
        planName: account.plan_name,
        creditsAvailable: account.credits_available,
        progenOrigin: cfg.progenOrigin,
      }),
    };
  }
  return { userId };
}
