import { createServerOnlyFn } from '@tanstack/react-start';

import { ProgenAdapter, toProgenRequest } from '@/core/adapters/progen-adapter';
import { PROGEN_DUB_MODEL, toDubRequest } from '@/lib/progen/progen-dub';

import type { GenerationProviderDefinition } from './contracts';

export const PROGEN_PROVIDER_ID = 'progen';

/** proGen Flow's only provider: proGen's own generation API, accounts and credits. */
export const progenGenerationProvider: GenerationProviderDefinition = {
  id: PROGEN_PROVIDER_ID,
  label: 'proGen',
  supports: ['image', 'video'],
  modelBindings: [
    { modelId: 'progen-image', effectId: 2001, upstreamModelId: 'progen-image', uploadPath: 'progen/image', imageBucketName: 'image' },
    { modelId: 'progen-video', effectId: 2002, upstreamModelId: 'progen-video', uploadPath: 'progen/video', imageBucketName: 'image' },
    { modelId: 'progen-dub', effectId: 2003, upstreamModelId: 'progen-dub', uploadPath: 'progen/dub', imageBucketName: 'image' },
  ],
  createAdapter: createServerOnlyFn((effect) => new ProgenAdapter(effect)),
  validateInput: createServerOnlyFn((effect, input) => {
    if (effect.model === PROGEN_DUB_MODEL) toDubRequest(input);
    else toProgenRequest(input, effect.type === 2 ? 'image' : 'video');
  }),
};
