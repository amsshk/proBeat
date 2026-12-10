/**
 * proGen Flow pricing. Shared by the price shown before Generate, the precheck
 * that refuses a changed price, and the adapter that passes the confirmed price
 * to proGen as max_token_spend. Browser-safe (no Node imports).
 */
export type ProgenMedia = 'image' | 'video';
export type ProgenAspect = '16:9' | '9:16' | '1:1';

/** proGen renders up to 15 s per clip in Flow; longer videos are chained clips. */
export const PROGEN_CLIP_SECONDS = 15;
/** At this length and above, Flow chains clips and stitches them (no clip runs past 15 s). */
export const PROGEN_CHAIN_FROM_SECONDS = PROGEN_CLIP_SECONDS + 1;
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

/** A step may last 3 to 15 s: proGen's shortest and longest clip. */
export const PROGEN_STEP_MIN_SECONDS = 3;
export const PROGEN_STEP_MAX_SECONDS = 15;
const MAX_STEPS = 12;
const STEP_LINE = /^\s*(?:(?:shot|step|scene)\s*)?(\d{1,2})\s*[.):\-\u2013]\s+(\S.*)$/i;

/**
 * A brief with numbered steps ("1. ...", "Shot 2: ...", one per line). Lines before the
 * first step are the brief; a line after a step continues it. Fewer than two steps
 * means no steps: the whole prompt is the brief.
 */
export function parseSteps(prompt: string): { brief: string; steps: string[] } {
  const brief: string[] = [];
  const steps: string[] = [];
  for (const raw of prompt.split(/\r?\n/)) {
    const line = raw.trim();
    const step = STEP_LINE.exec(raw);
    if (step) steps.push(step[2].trim());
    else if (line && steps.length) steps[steps.length - 1] += ` ${line}`;
    else if (line) brief.push(line);
  }
  if (steps.length < 2) return { brief: prompt.trim(), steps: [] };
  return { brief: brief.join(' ').replace(/^brief\s*:\s*/i, ''), steps };
}

/** How many steps the prompt in these settings has (0 = none). */
export function stepCount(input: Record<string, unknown>): number {
  if (typeof input.progenSteps === 'number' && Number.isInteger(input.progenSteps)) return input.progenSteps;
  return typeof input.prompt === 'string' ? parseSteps(input.prompt).steps.length : 0;
}

/**
 * Clip lengths for a video. Steps that split the length evenly into 3-15 s clips
 * become one clip each (30 s, 6 steps: six 5 s clips). Otherwise one clip below 30 s,
 * else 15 s clips (the last may be shorter).
 */
export function planClips(seconds: number, steps = 0): number[] {
  if (steps >= 2 && steps <= MAX_STEPS && seconds % steps === 0) {
    const each = seconds / steps;
    if (each >= PROGEN_STEP_MIN_SECONDS && each <= PROGEN_STEP_MAX_SECONDS) return Array<number>(steps).fill(each);
  }
  if (seconds < PROGEN_CHAIN_FROM_SECONDS) return [seconds];
  const clips: number[] = [];
  for (let left = seconds; left > 0; left -= PROGEN_CLIP_SECONDS) clips.push(Math.min(left, PROGEN_CLIP_SECONDS));
  return clips;
}

/** Clips for these Flow settings (videos only). */
export const clipsFor = (input: Record<string, unknown>) => planClips(videoSeconds(input), stepCount(input));

/** The prompt for clip `index` of `count`: the brief plus that clip's step, when the steps make the clips. */
export function clipPrompt(prompt: string, index: number, count: number): string {
  const { brief, steps } = parseSteps(prompt);
  if (count < 2 || steps.length !== count) return prompt.trim();
  return [brief, steps[index]].filter(Boolean).join(' ');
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
export const progenPriceKey = ({ modelId, duration, outputQuality, hasReference, steps = 0 }: {
  modelId: string; duration?: unknown; outputQuality?: unknown; hasReference: boolean; steps?: number;
}) => modelId === 'progen-dub' ? 'progen-dub' : [modelId, modelId === 'progen-video' ? String(duration ?? '5s') : '', modelId === 'progen-video' ? String(outputQuality ?? '720p') : '', hasReference ? 'ref' : '', modelId === 'progen-video' && steps >= 2 ? `steps${steps}` : ''].join('|');
