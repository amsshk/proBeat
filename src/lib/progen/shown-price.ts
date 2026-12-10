import { isProgenFlow } from './flow-config';
import { parseSteps, progenPriceKey } from './progen-pricing';

/**
 * The price each composer last showed, by price key. When the customer presses
 * Generate, that number goes with the request as progenMaxCredits; the server
 * refuses if proGen's price is now higher. Nothing shown, nothing sent: the
 * server then asks the customer to wait for the price.
 */
const shown = new Map<string, number>();

export const rememberShownPrice = (key: string, credits: number) => shown.set(key, credits);

type GenerationLike = { modelId?: unknown; prompt?: unknown; references?: unknown; parameters?: Record<string, unknown> };

/** Adds the shown price to a proGen generation request, in place, once. */
export function attachShownPrice<T>(generation: T): T {
  if (!isProgenFlow() || !generation || typeof generation !== 'object') return generation;
  const request = generation as GenerationLike;
  const modelId = typeof request.modelId === 'string' ? request.modelId : '';
  if (!modelId.startsWith('progen-')) return generation;
  request.parameters ??= {};
  if (request.parameters.progenMaxCredits !== undefined) return generation;
  const key = progenPriceKey({
    modelId,
    duration: request.parameters.wmDuration,
    outputQuality: request.parameters.wmOutputQuality,
    hasReference: Array.isArray(request.references) && request.references.length > 0,
    steps: typeof request.prompt === 'string' ? parseSteps(request.prompt).steps.length : 0,
  });
  const credits = shown.get(key);
  if (credits !== undefined) request.parameters.progenMaxCredits = credits;
  return generation;
}
