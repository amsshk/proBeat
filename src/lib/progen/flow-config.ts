/**
 * proGen Flow hosting mode. Off by default, so the fork still runs as the
 * single-user local workspace it came from; on (PROGEN_FLOW=1) it serves many
 * proGen customers, each with their own data folder, behind proGen sign-in.
 */
export type ProgenFlowConfig = {
  /** Browser-facing origin of Flow, e.g. https://flow.preview.progen.test */
  publicOrigin: string;
  /** Browser-facing proGen origin, e.g. https://preview.progen.test */
  progenOrigin: string;
  /** Where Flow's server reaches proGen's API (server to server). */
  progenApi: string;
  serviceKey: string;
  cookieKey: string;
  /** Prompt-only mock media instead of proGen's result (isolated preview). */
  mockMedia: boolean;
};

const origin = (name: string, value: string | undefined) => {
  const url = new URL(value ?? '');
  if (url.protocol !== 'https:' || url.username || url.password || url.pathname !== '/' || url.search || url.hash) {
    throw new Error(`${name} must be an https origin with no path.`);
  }
  return url.origin;
};

let cached: ProgenFlowConfig | null | undefined;

/**
 * Server: PROGEN_FLOW=1 at runtime. Browser: the hosted image is built with
 * VITE_PROGEN_FLOW=1, so menus show proGen's models without a round trip.
 */
export function isProgenFlow(): boolean {
  if (typeof window === 'undefined') {
    return typeof process !== 'undefined' && process.env?.PROGEN_FLOW === '1';
  }
  return (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_PROGEN_FLOW === '1';
}

export function getProgenFlowConfig(): ProgenFlowConfig {
  if (cached) return cached;
  if (!isProgenFlow()) throw new Error('proGen Flow mode is off.');
  const env = process.env;
  const serviceKey = env.PROGEN_FLOW_SERVICE_KEY ?? '';
  const cookieKey = env.PROGEN_FLOW_COOKIE_KEY ?? '';
  if (serviceKey.length < 32 || cookieKey.length < 32) {
    throw new Error('PROGEN_FLOW_SERVICE_KEY and PROGEN_FLOW_COOKIE_KEY must be at least 32 characters.');
  }
  cached = {
    publicOrigin: origin('PROGEN_FLOW_PUBLIC_ORIGIN', env.PROGEN_FLOW_PUBLIC_ORIGIN),
    progenOrigin: origin('PROGEN_PUBLIC_ORIGIN', env.PROGEN_PUBLIC_ORIGIN),
    progenApi: origin('PROGEN_API_ORIGIN', env.PROGEN_API_ORIGIN),
    serviceKey,
    cookieKey,
    mockMedia: env.PROGEN_FLOW_MOCK_MEDIA === '1',
  };
  return cached;
}

/** Only for tests. */
export function resetProgenFlowConfigForTests() {
  cached = undefined;
}
