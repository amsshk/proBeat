import { isProgenFlow } from './flow-config';

const MOCK = /^data:(image\/png|video\/mp4);base64,[A-Za-z0-9+/]+=*$/;

/**
 * Media hosted Flow may download into a customer's project: proGen's own signed
 * result URLs (hosts in PROGEN_FLOW_MEDIA_HOSTS) and, in the isolated preview,
 * the inline placeholder media the proGen adapter makes.
 */
export function isApprovedProgenMediaUrl(url: string): boolean {
  if (!isProgenFlow()) return false;
  // A chain Flow stitched itself, waiting in the customer's own folder.
  if (url.startsWith('progen-local:')) return /^progen-local:stitched-[0-9a-f-]{36}\.mp4$/.test(url);
  if (url.startsWith('data:')) return process.env.PROGEN_FLOW_MOCK_MEDIA === '1' && MOCK.test(url);
  try {
    const parsed = new URL(url);
    const hosts = (process.env.PROGEN_FLOW_MEDIA_HOSTS ?? '').split(',').map((h) => h.trim()).filter(Boolean);
    return parsed.protocol === 'https:' && hosts.includes(parsed.hostname);
  } catch {
    return false;
  }
}
