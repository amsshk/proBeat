import { isPublicHttpMediaUrl } from '@/core/effects/beatapi-media-url';
import { isProgenFlow } from '@/lib/progen/flow-config';

export type GenerationReferenceAssetDelivery = {
  publicUrl: string;
  source: string;
  metadata: unknown;
};

export const getProviderGenerationAssetUrl = (
  asset: GenerationReferenceAssetDelivery
) => {
  // proGen result links are signed and expire, so hosted Flow always re-uploads references.
  if (isProgenFlow()) return null;
  if (
    asset.source !== 'provider' ||
    !asset.metadata ||
    typeof asset.metadata !== 'object'
  ) {
    return null;
  }
  const providerUrl = (asset.metadata as Record<string, unknown>).providerUrl;
  return typeof providerUrl === 'string' && isPublicHttpMediaUrl(providerUrl)
    ? providerUrl
    : null;
};

export const needsManagedGenerationReferenceUpload = (
  asset: GenerationReferenceAssetDelivery
) =>
  !isPublicHttpMediaUrl(asset.publicUrl) &&
  !getProviderGenerationAssetUrl(asset);
