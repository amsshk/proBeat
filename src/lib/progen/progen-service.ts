import { getProgenFlowConfig } from './flow-config';

export type ProgenAccount = {
  user_id: string;
  plan_id: string | null;
  plan_name: string | null;
  allowed: boolean;
  credits_available: number;
};

export class ProgenServiceError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}

/** Server-to-server call into proGen's /api/flow/* bridge. Never from a browser. */
export async function progenService<T>(
  path: string,
  { user, method = 'GET', body }: { user?: string; method?: 'GET' | 'POST'; body?: unknown } = {}
): Promise<T> {
  const cfg = getProgenFlowConfig();
  const headers: Record<string, string> = { authorization: `Bearer ${cfg.serviceKey}` };
  if (user) headers['x-progen-user'] = user;
  if (body !== undefined) headers['content-type'] = 'application/json';
  const response = await fetch(`${cfg.progenApi}/api/flow/${path}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
    redirect: 'error',
    signal: AbortSignal.timeout(20_000),
  });
  const data = (await response.json().catch(() => ({}))) as Record<string, unknown>;
  if (!response.ok) {
    throw new ProgenServiceError(
      response.status,
      typeof data.error === 'string' ? data.error : `proGen answered ${response.status}.`
    );
  }
  return data as T;
}

/** Upload a reference image (JPEG or PNG) into proGen; returns the image_url proGen generation accepts. */
export async function uploadProgenReference(userId: string, bytes: Uint8Array, contentType: 'image/png' | 'image/jpeg') {
  const cfg = getProgenFlowConfig();
  const response = await fetch(`${cfg.progenApi}/api/flow/reference`, {
    method: 'POST',
    headers: { authorization: `Bearer ${cfg.serviceKey}`, 'x-progen-user': userId, 'content-type': contentType },
    body: new Blob([new Uint8Array(bytes)], { type: contentType }),
    redirect: 'error',
    signal: AbortSignal.timeout(60_000),
  });
  const data = (await response.json().catch(() => ({}))) as { image_url?: string; error?: string };
  if (!response.ok || typeof data.image_url !== 'string') {
    throw new ProgenServiceError(response.status, data.error ?? `proGen answered ${response.status}.`);
  }
  return data.image_url;
}

/** Upload a video to dub (MP4) into proGen; returns the video_url proGen dubbing accepts. */
export async function uploadProgenReferenceVideo(userId: string, bytes: Uint8Array) {
  const cfg = getProgenFlowConfig();
  const response = await fetch(`${cfg.progenApi}/api/flow/reference-video`, {
    method: 'POST',
    headers: { authorization: `Bearer ${cfg.serviceKey}`, 'x-progen-user': userId, 'content-type': 'video/mp4' },
    body: new Blob([new Uint8Array(bytes)], { type: 'video/mp4' }),
    redirect: 'error',
    signal: AbortSignal.timeout(180_000),
  });
  const data = (await response.json().catch(() => ({}))) as { video_url?: string; error?: string };
  if (!response.ok || typeof data.video_url !== 'string') {
    throw new ProgenServiceError(response.status, data.error ?? `proGen answered ${response.status}.`);
  }
  return data.video_url;
}

const accountCache = new Map<string, { at: number; account: ProgenAccount }>();
const ACCOUNT_TTL_MS = 30_000;

/** Plan and credits, re-read at most every 30 s so a downgrade takes effect quickly. */
export async function getProgenAccount(userId: string, { fresh = false } = {}): Promise<ProgenAccount> {
  const hit = accountCache.get(userId);
  if (!fresh && hit && Date.now() - hit.at < ACCOUNT_TTL_MS) return hit.account;
  const account = await progenService<ProgenAccount>('account', { user: userId });
  accountCache.set(userId, { at: Date.now(), account });
  return account;
}

export function rememberProgenAccount(account: ProgenAccount) {
  accountCache.set(account.user_id, { at: Date.now(), account });
}
