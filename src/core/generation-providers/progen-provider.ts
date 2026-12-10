import { createServerOnlyFn } from '@tanstack/react-start';

import { ProgenAdapter, toProgenRequest } from '@/core/adapters/progen-adapter';
import { PROGEN_DUB_MODEL, toDubRequest } from '@/lib/progen/progen-dub';

import type { GenerationProviderDefinition } from './contracts';

export const PROGEN_PROVIDER_ID = 'progen';

/**
 * proGen Dub is on unless the image is built with VITE_PROGEN_DUB=0 (a deployment
 * without the dubbing provider's key). Off, Flow doesn't offer the Dub model at all.
 */
export const progenDubEnabled = (): boolean =>
  (import.meta as { env?: Record<string, string | undefined> }).env?.VITE_PROGEN_DUB !== '0';

/** proGen Flow's only provider: proGen's own generation API, accounts and credits. */
export const progenGenerationProvider: GenerationProviderDefinition = {
  id: PROGEN_PROVIDER_ID,
  label: 'proGen',
  supports: ['image', 'video'],
  modelBindings: [
    { modelId: 'progen-image', effectId: 2001, upstreamModelId: 'progen-image', uploadPath: 'progen/image', imageBucketName: 'image' },
    { modelId: 'progen-video', effectId: 2002, upstreamModelId: 'progen-video', uploadPath: 'progen/video', imageBucketName: 'image' },
    ...(progenDubEnabled()
      ? [{ modelId: 'progen-dub', effectId: 2003, upstreamModelId: 'progen-dub', uploadPath: 'progen/dub', imageBucketName: 'image' }]
      : []),
  ],
  createAdapter: createServerOnlyFn((effect) => new ProgenAdapter(effect)),
  validateInput: createServerOnlyFn((effect, input) => {
    if (effect.model === PROGEN_DUB_MODEL) toDubRequest(input);
    else toProgenRequest(input, effect.type === 2 ? 'image' : 'video');
  }),
};
