import { getProgenFlowConfig } from '@/lib/progen/flow-config';
import { progenService, ProgenServiceError } from '@/lib/progen/progen-service';

import { BaseAdapter, type GenerationResult } from './base-adapter';

// Browser-safe on purpose: the provider registry is bundled for the browser too.
// Node-only work (placeholder media) is imported only when a result arrives.
const requireFlowUserId = () => {
  const read = (globalThis as { __progenFlowUserId?: () => string | undefined }).__progenFlowUserId;
  const userId = read?.();
  if (!userId) throw new Error('No proGen Flow customer for this request.');
  return userId;
};

export type Aspect = '16:9' | '9:16' | '1:1';
const ASPECTS = new Set<Aspect>(['16:9', '9:16', '1:1']);
const QUALITY: Record<string, 'preview' | 'standard' | 'hd'> = { '480p': 'preview', '720p': 'standard', '1080p': 'hd' };

/** What Flow asked for, by proGen workflow id, so mock media has the right shape. */
const requested = new Map<string, { media: 'image' | 'video'; aspect: Aspect; seconds: number }>();

export function toProgenRequest(input: Record<string, unknown>, media: 'image' | 'video') {
  const prompt = typeof input.prompt === 'string' ? input.prompt.trim() : '';
  if (!prompt) throw new Error('Write a prompt first.');
  const aspect = ASPECTS.has(input.aspect_ratio as Aspect) ? (input.aspect_ratio as Aspect) : media === 'image' ? '1:1' : '16:9';
  const seconds = media === 'video' ? Number.parseInt(String(input.wmDuration ?? '5s'), 10) || 5 : 0;
  return {
    prompt,
    media,
    aspect,
    ...(media === 'video'
      ? { seconds, quality: QUALITY[String(input.wmOutputQuality ?? '720p')] ?? 'standard' }
      : {}),
  };
}

/**
 * proGen generation for Flow. proGen's Director picks the model from the
 * customer's plan, holds the quoted credits and charges them; Flow only sees a
 * workflow id, progress and the finished media.
 */
export class ProgenAdapter extends BaseAdapter {
  private get media(): 'image' | 'video' {
    return this.effect.type === 2 ? 'image' : 'video';
  }

  async createGeneration(input: unknown): Promise<GenerationResult> {
    const user = requireFlowUserId();
    const request = toProgenRequest((input ?? {}) as Record<string, unknown>, this.media);
    try {
      const quote = await progenService<{ credits: number }>('quote', { user, method: 'POST', body: request });
      const started = await progenService<{ workflow_id: string; credits_quoted: number }>('generate', {
        user,
        method: 'POST',
        body: { ...request, request_token: `flow-${globalThis.crypto.randomUUID()}`, max_token_spend: quote.credits },
      });
      requested.set(started.workflow_id, {
        media: this.media,
        aspect: request.aspect,
        seconds: 'seconds' in request ? request.seconds ?? 0 : 0,
      });
      return { status: 'processing', output: { taskId: started.workflow_id, credits: started.credits_quoted } };
    } catch (error) {
      if (error instanceof ProgenServiceError) return { status: 'failed', error: error.message };
      throw error;
    }
  }

  async checkStatus(taskId: string): Promise<GenerationResult> {
    const user = requireFlowUserId();
    try {
      const status = await progenService<{ stage: string; pct: number }>(`status/${encodeURIComponent(taskId)}`, { user });
      if (status.stage === 'failed' || status.stage === 'refunded') {
        return { status: 'failed', error: 'proGen couldn’t make this one. Its credits were returned.' };
      }
      if (status.stage !== 'done') return { status: 'processing', output: { taskId, progress: status.pct } };
      const result = await progenService<{ simulated: boolean; asset_url: string | null; credits_charged: number }>(
        `result/${encodeURIComponent(taskId)}`,
        { user }
      );
      const url = result.simulated || getProgenFlowConfig().mockMedia || !result.asset_url
        ? await (await import('./progen-mock-media')).mockMedia(requested.get(taskId) ?? { media: this.media, aspect: this.media === 'image' ? '1:1' : '16:9', seconds: 5 })
        : result.asset_url;
      requested.delete(taskId);
      return { status: 'succeeded', output: { taskId, result_url: url, credits: result.credits_charged } };
    } catch (error) {
      if (error instanceof ProgenServiceError && error.status === 409) return { status: 'processing', output: { taskId } };
      if (error instanceof ProgenServiceError && error.status === 404) return { status: 'failed', error: 'This generation was not found in proGen.' };
      throw error;
    }
  }
}

