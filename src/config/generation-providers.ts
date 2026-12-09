import type { GenerationProviderRegistrar } from '@/core/generation-providers/contracts';
import { progenGenerationProvider } from '@/core/generation-providers/progen-provider';
import { isProgenFlow } from '@/lib/progen/flow-config';

/**
 * Source-level extension point for open-source forks.
 *
 * BeatAPI is registered by the core and remains the default. A fork can add a
 * provider implementation here and change ACTIVE_GENERATION_PROVIDER_ID.
 * Keep credentials inside that provider's server-only implementation.
 */
// proGen Flow fork: hosted Flow (PROGEN_FLOW=1) uses only proGen's own generation
// API, accounts and credits. The plain single-user local mode keeps upstream's
// BeatAPI catalog so upstream behaviour and tests stay comparable.
export const ACTIVE_GENERATION_PROVIDER_ID = isProgenFlow() ? 'progen' : 'beatapi';

export function registerProjectGenerationProviders(
  register: GenerationProviderRegistrar
) {
  register(progenGenerationProvider);
}
