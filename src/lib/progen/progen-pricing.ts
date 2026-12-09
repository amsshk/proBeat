/**
 * proGen Flow pricing. Shared by the price shown before Generate, the precheck
 * that refuses a changed price, and the adapter that passes the confirmed price
 * to proGen as max_token_spend. Browser-safe (no Node imports).
 */
export type ProgenMedia = 'image' | 'video';
export type ProgenAspect = '16:9' | '9:16' | '1:1';

/** proGen renders up to 15 s per clip in Flow; longer videos are chained clips. */
export const PROGEN_CLIP_SECONDS = 15;
/** At this length and above, Flow chains clips and stitches them. */
export const PROGEN_CHAIN_FROM_SECONDS = 30;
export const PROGEN_MAX_SECONDS = 60;

const ASPECTS = new Set<ProgenAspect>(['16:9', '9:16', '1:1']);
const QUALITY: Record<string, 'preview' | 'standard' | 'hd'> = { '480p': 'preview', '720p': 'standard', '1080p': 'hd' };

export type ProgenRequest = {
  prompt: string;
  media: ProgenMedia;
  aspect: ProgenAspect;
  seconds?: number;
  quality?: 'preview' | 'standard' | 'hd';
  image_url?: string;
};

export const progenMediaForModel = (modelId: string): ProgenMedia | null =>
  modelId === 'progen-image' ? 'image' : modelId === 'progen-video' ? 'video' : null;

export function videoSeconds(input: Record<string, unknown>): number {
  const seconds = Number.parseInt(String(input.wmDuration ?? '5s'), 10) || 5;
  return Math.min(Math.max(seconds, 1), PROGEN_MAX_SECONDS);
}

/** Clip lengths for a video: one clip below 30 s, otherwise 15 s clips (last one may be shorter). */
export function planClips(seconds: number): number[] {
  if (seconds < PROGEN_CHAIN_FROM_SECONDS) return [seconds];
  const clips: number[] = [];
  for (let left = seconds; left > 0; left -= PROGEN_CLIP_SECONDS) clips.push(Math.min(left, PROGEN_CLIP_SECONDS));
  return clips;
}

/** Flow settings to one proGen request (a single clip for videos). */
export function toProgenRequest(input: Record<string, unknown>, media: ProgenMedia, clipSeconds?: number): ProgenRequest {
  const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
  if (!prompt) throw new Error('Write a prompt first.');
  const aspect = ASPECTS.has(input.aspect_ratio as ProgenAspect) ? (input.aspect_ratio as ProgenAspect) : media === 'image' ? '1:1' : '16:9';
  const images = Array.isArray(input.image_urls) ? input.image_urls.filter((u): u is string => typeof u === 'string' && !!u) : [];
  if (media === 'image') return { prompt, media, aspect };
  return {
    prompt,
    media,
    aspect,
    seconds: clipSeconds ?? videoSeconds(input),
    quality: QUALITY[String(input.wmOutputQuality ?? '720p')] ?? 'standard',
    ...(images[0] ? { image_url: images[0] } : {}),
  };
}

export type ProgenQuote = { credits: number; clips: number[]; clipCredits: number[] };

/** Key of everything that changes the price, so a shown price matches a submitted request. */
export const progenPriceKey = ({ modelId, duration, outputQuality, hasReference }: {
  modelId: string; duration?: unknown; outputQuality?: unknown; hasReference: boolean;
}) => [modelId, modelId === 'progen-video' ? String(duration ?? '5s') : '', modelId === 'progen-video' ? String(outputQuality ?? '720p') : '', hasReference ? 'ref' : ''].join('|');
