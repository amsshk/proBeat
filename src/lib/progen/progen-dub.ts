/**
 * proGen Dub in Flow: the customer's own video (MP4, 8-50 s), dubbed into another
 * language by proGen. Browser-safe (no Node imports). proGen quotes and charges by the
 * video's length; Flow shows the price for the longest video before Generate and the
 * customer is charged for the actual length (never more than shown).
 */
export const PROGEN_DUB_MODEL = 'progen-dub';
export const DUB_MIN_SECONDS = 8;
export const DUB_MAX_SECONDS = 50;
export const DUB_LANGUAGES = new Set(['en', 'es', 'fr', 'de', 'it', 'pt', 'nl', 'pl', 'ru', 'tr', 'ar', 'hi', 'ja', 'ko', 'zh']);

export type DubRequest = { video_url: string; language: string; seconds: number };

/** Flow settings to one dub request; throws a customer-facing message when something is missing. */
export function toDubRequest(input: Record<string, unknown>): DubRequest {
  const videos = Array.isArray(input.video_urls) ? input.video_urls.filter((u): u is string => typeof u === 'string' && !!u) : [];
  const video = videos[0] ?? (typeof input.video_url === 'string' ? input.video_url : '');
  if (!video) throw new Error('Add the video to dub first.');
  const language = typeof input.language === 'string' ? input.language : '';
  if (!DUB_LANGUAGES.has(language)) throw new Error('Choose a language to dub into.');
  const raw = Number(input.sourceVideoDurationSeconds);
  if (!Number.isFinite(raw) || raw <= 0) throw new Error('Flow couldn’t read the video’s length. Try another MP4.');
  const seconds = Math.ceil(raw);
  if (seconds < DUB_MIN_SECONDS || seconds > DUB_MAX_SECONDS) {
    throw new Error(`Dubbing takes a video of ${DUB_MIN_SECONDS} to ${DUB_MAX_SECONDS} seconds. This one is ${seconds} s.`);
  }
  return { video_url: video, language, seconds };
}
