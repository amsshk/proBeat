import { createHmac, timingSafeEqual } from 'node:crypto';

export const FLOW_COOKIE = '__Host-progen_flow';
export const FLOW_SESSION_SECONDS = 12 * 60 * 60;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

const sign = (key: string, payload: string) =>
  createHmac('sha256', key).update(`flow-session\0${payload}`).digest('base64url');

export function createFlowSessionCookie(key: string, userId: string, now = Date.now()): string {
  if (!UUID.test(userId)) throw new Error('Not a proGen user id.');
  const payload = `${userId}.${Math.floor(now / 1000) + FLOW_SESSION_SECONDS}`;
  return `${FLOW_COOKIE}=${payload}.${sign(key, payload)}; Path=/; Max-Age=${FLOW_SESSION_SECONDS}; HttpOnly; Secure; SameSite=Lax`;
}

export const clearFlowSessionCookie = () => `${FLOW_COOKIE}=; Path=/; Max-Age=0; HttpOnly; Secure; SameSite=Lax`;

/** The signed-in proGen user id, or null for a missing, altered or expired cookie. */
export function readFlowSession(key: string, cookieHeader: string | null, now = Date.now()): string | null {
  if (!cookieHeader) return null;
  const values = cookieHeader
    .split(';')
    .map((part) => part.trim())
    .filter((part) => part.startsWith(`${FLOW_COOKIE}=`))
    .map((part) => part.slice(FLOW_COOKIE.length + 1));
  if (values.length !== 1) return null;
  const [userId, expires, signature, ...rest] = values[0].split('.');
  if (rest.length || !userId || !expires || !signature || !UUID.test(userId) || !/^\d{1,12}$/.test(expires)) return null;
  const expected = Buffer.from(sign(key, `${userId}.${expires}`));
  const given = Buffer.from(signature);
  if (expected.length !== given.length || !timingSafeEqual(expected, given)) return null;
  if (Number(expires) * 1000 <= now) return null;
  return userId;
}
