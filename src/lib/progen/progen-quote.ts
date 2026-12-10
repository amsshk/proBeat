import { DUB_MAX_SECONDS, PROGEN_DUB_MODEL } from './progen-dub';
import { progenService } from './progen-service';
import { clipPrompt, clipsFor, progenMediaForModel, toProgenRequest, type ProgenQuote } from './progen-pricing';

const REFERENCE_PLACEHOLDER = 'https://reference.invalid/quote.png';

/**
 * proGen's price for a Flow generation, in credits: one quote per clip, summed.
 * Asks proGen every time; Flow never computes a price itself.
 */
export async function quoteProgen(userId: string, modelId: string, input: Record<string, unknown>): Promise<ProgenQuote> {
  if (modelId === PROGEN_DUB_MODEL) {
    // Before Generate Flow doesn't know the video's length: the price shown is for the
    // longest video, and the customer pays for the actual length (see quoteDub).
    const seconds = typeof input.progenDubSeconds === 'number' ? input.progenDubSeconds : DUB_MAX_SECONDS;
    const { credits } = await progenService<{ credits: number }>('dub/quote', { user: userId, method: 'POST', body: { seconds } });
    return { credits, clips: [], clipCredits: [credits] };
  }
  const media = progenMediaForModel(modelId);
  if (!media) throw new Error(`Model ${modelId} is not a proGen model.`);
  const withPrompt = { ...input, prompt: typeof input.prompt === 'string' && input.prompt.trim() ? input.prompt : 'price' };
  const clips = media === 'video' ? clipsFor(withPrompt) : [0];
  const clipCredits: number[] = [];
  const quoted = new Map<number, number>();
  for (const [index, seconds] of clips.entries()) {
    if (!quoted.has(seconds)) {
      const request = toProgenRequest(withPrompt, media, media === 'video' ? seconds : undefined);
      if (media === 'video') request.prompt = clipPrompt(request.prompt, index, clips.length);
      // Later clips of a chain start from the previous clip's last frame.
      const body = media === 'video' && (index > 0 || request.image_url) ? { ...request, image_url: REFERENCE_PLACEHOLDER } : request;
      quoted.set(seconds, (await progenService<{ credits: number }>('quote', { user: userId, method: 'POST', body })).credits);
    }
    clipCredits.push(quoted.get(seconds)!);
  }
  return { credits: clipCredits.reduce((a, b) => a + b, 0), clips: media === 'video' ? clips : [], clipCredits };
}

/** Precheck: the customer must have seen this price (or a higher one) before Generate. */
export async function assertProgenPrice(userId: string, modelId: string, input: Record<string, unknown>) {
  const max = input.progenMaxCredits;
  if (typeof max !== 'number' || !Number.isInteger(max) || max < 0) {
    throw new ProgenPriceError(400, 'Wait for the credit price to show, then press Generate.');
  }
  const quote = await quoteProgen(userId, modelId, input);
  if (quote.credits > max) {
    throw new ProgenPriceError(409, `The price is now ${quote.credits.toLocaleString('en-US')} credits. Check it and press Generate again.`);
  }
  return quote;
}

export class ProgenPriceError extends Error {
  constructor(readonly status: number, message: string) {
    super(message);
  }
}
