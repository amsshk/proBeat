import { getProgenFlowConfig } from '@/lib/progen/flow-config';
import {
  clipPrompt,
  clipsFor,
  progenMediaForModel,
  toProgenRequest,
  type ProgenMedia,
  type ProgenRequest,
} from '@/lib/progen/progen-pricing';
import { PROGEN_DUB_MODEL, toDubRequest } from '@/lib/progen/progen-dub';
import { progenService, ProgenServiceError } from '@/lib/progen/progen-service';

import { BaseAdapter, type GenerationResult } from './base-adapter';

// Browser-safe on purpose: the provider registry is bundled for the browser too.
// Node-only work (media files, ffmpeg) lives in progen-media-work.ts and is
// imported only on the server, when a result arrives.
const requireFlowUserId = () => {
  const read = (globalThis as { __progenFlowUserId?: () => string | undefined }).__progenFlowUserId;
  const userId = read?.();
  if (!userId) throw new Error('No proGen Flow customer for this request.');
  return userId;
};

export { toProgenRequest };

/**
 * State of one Flow generation, carried in its provider task id so it survives
 * restarts: a single proGen workflow, or a chain of clips that Flow stitches.
 */
export type ProgenTask = {
  v: 1;
  /** Random id of this generation; with the clip index it names each clip start, so none starts twice. */
  seed: string;
  media: ProgenMedia;
  /** The confirmed request of the first clip; later clips reuse it with their own seconds and first frame. */
  base: ProgenRequest;
  clips: number[];
  /** Confirmed credits per clip (proGen refuses a clip whose price went up). */
  credits: number[];
  /** proGen workflow id per started clip. */
  workflows: string[];
  /** Finished clips, as Flow-local files ready to stitch. */
  done: string[];
};

const PREFIX = 'progen:';
export const encodeTask = (task: ProgenTask) =>
  PREFIX + btoa(unescape(encodeURIComponent(JSON.stringify(task)))).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
export function decodeTask(taskId: string): ProgenTask | null {
  if (!taskId.startsWith(PREFIX)) return null;
  try {
    const b64 = taskId.slice(PREFIX.length).replace(/-/g, '+').replace(/_/g, '/');
    const task = JSON.parse(decodeURIComponent(escape(atob(b64 + '='.repeat((4 - (b64.length % 4)) % 4))))) as ProgenTask;
    // Tasks from before clip starts were recorded have no seed: never resume those.
    return task.v === 1 && typeof task.seed === 'string' && /^[0-9a-f-]{36}$/.test(task.seed) ? task : null;
  } catch {
    return null;
  }
}

const failed = (error: string): GenerationResult => ({ status: 'failed', error });

/**
 * proGen generation for Flow. proGen's Director picks the model from the
 * customer's plan, holds the confirmed credits and charges them; Flow only sees
 * workflow ids, progress and finished media.
 */
export class ProgenAdapter extends BaseAdapter {
  private get media(): ProgenMedia {
    return progenMediaForModel(this.effect.model) ?? (this.effect.type === 2 ? 'image' : 'video');
  }

  async createGeneration(input: unknown): Promise<GenerationResult> {
    const user = requireFlowUserId();
    const values = (input ?? {}) as Record<string, unknown>;
    const confirmed = values.progenMaxCredits;
    if (typeof confirmed !== 'number' || !Number.isInteger(confirmed) || confirmed < 0) {
      return failed('Wait for the credit price to show, then press Generate.');
    }
    if (this.effect.model === PROGEN_DUB_MODEL) return this.createDub(user, values, confirmed);
    const media = this.media;
    const clips = media === 'video' ? clipsFor(values) : [0];
    const base = toProgenRequest(values, media, media === 'video' ? clips[0] : undefined);
    try {
      const { quoteProgen } = await import('@/lib/progen/progen-quote');
      const quote = await quoteProgen(user, this.effect.model, values);
      if (quote.credits > confirmed) {
        return failed(`The price is now ${quote.credits.toLocaleString('en-US')} credits. Check it and press Generate again.`);
      }
      const task: ProgenTask = { v: 1, seed: globalThis.crypto.randomUUID(), media, base, clips, credits: quote.clipCredits, workflows: [], done: [] };
      await this.startClip(user, task, base.image_url);
      return { status: 'processing', output: { taskId: encodeTask(task), credits: quote.credits, progress: 0 } };
    } catch (error) {
      if (error instanceof ProgenServiceError) return failed(error.message);
      throw error;
    }
  }

  /** A dub: one proGen workflow, charged for the video's actual length (at most the price shown). */
  private async createDub(user: string, values: Record<string, unknown>, confirmed: number): Promise<GenerationResult> {
    let dub;
    try {
      dub = toDubRequest(values);
    } catch (error) {
      return failed(error instanceof Error ? error.message : 'Add the video to dub first.');
    }
    try {
      const { quoteProgen } = await import('@/lib/progen/progen-quote');
      const quote = await quoteProgen(user, PROGEN_DUB_MODEL, { progenDubSeconds: dub.seconds });
      if (quote.credits > confirmed) {
        return failed(`The price is now ${quote.credits.toLocaleString('en-US')} credits. Check it and press Generate again.`);
      }
      const task: ProgenTask = {
        v: 1, seed: globalThis.crypto.randomUUID(), media: 'video',
        base: { prompt: `Dub into ${dub.language}`, media: 'video', aspect: '16:9', seconds: dub.seconds },
        clips: [dub.seconds], credits: [quote.credits], workflows: [], done: [],
      };
      const work = await import('./progen-media-work');
      const started = await progenService<{ workflow_id: string }>('dub', {
        user,
        method: 'POST',
        body: { ...dub, request_token: `flow-${task.seed}-0`, max_token_spend: quote.credits },
      });
      await work.recordClipStart(task.seed, 0, started.workflow_id);
      task.workflows.push(started.workflow_id);
      return { status: 'processing', output: { taskId: encodeTask(task), credits: quote.credits, progress: 0 } };
    } catch (error) {
      if (error instanceof ProgenServiceError) return failed(error.message);
      throw error;
    }
  }

  private async startClip(user: string, task: ProgenTask, firstFrame?: string) {
    const index = task.workflows.length;
    if (index >= task.clips.length) throw new Error('Every clip of this video has already started.');
    // Once per clip, even if a poll repeats: the first start is recorded on disk and reused.
    const work = await import('./progen-media-work');
    const recorded = await work.recordedClipStart(task.seed, index);
    if (recorded) {
      task.workflows.push(recorded);
      return;
    }
    const request: ProgenRequest = {
      ...task.base,
      ...(task.media === 'video' ? { prompt: clipPrompt(task.base.prompt, index, task.clips.length) } : {}),
      ...(task.media === 'video' ? { seconds: task.clips[index] } : {}),
      ...(firstFrame ? { image_url: firstFrame } : {}),
    };
    if (!firstFrame) delete request.image_url;
    const started = await progenService<{ workflow_id: string }>('generate', {
      user,
      method: 'POST',
      // Same token for the same clip: proGen attaches a repeated start to the first one.
      body: { ...request, request_token: `flow-${task.seed}-${index}`, max_token_spend: task.credits[index] },
    });
    await work.recordClipStart(task.seed, index, started.workflow_id);
    task.workflows.push(started.workflow_id);
  }

  async checkStatus(taskId: string): Promise<GenerationResult> {
    const user = requireFlowUserId();
    const task = decodeTask(taskId);
    if (!task) return failed('This generation was started by an older version of Flow.');
    const index = task.workflows.length - 1;
    const wid = task.workflows[index];
    const progress = (pct: number) => Math.round(((index + pct / 100) / task.clips.length) * (task.clips.length > 1 ? 95 : 100));
    try {
      const status = await progenService<{ stage: string; pct: number }>(`status/${encodeURIComponent(wid)}`, { user });
      if (status.stage === 'failed') {
        await (await import('./progen-media-work')).forgetClipStarts(task.seed, task.clips.length);
        return failed(task.clips.length > 1
          ? `proGen couldn’t make clip ${index + 1} of ${task.clips.length}. That clip’s credits were returned; earlier clips were charged.`
          : 'proGen couldn’t make this one. Its credits were returned.');
      }
      if (status.stage !== 'done') return { status: 'processing', output: { taskId, progress: progress(status.pct ?? 0) } };
      const result = await progenService<{ simulated: boolean; asset_url: string | null }>(`result/${encodeURIComponent(wid)}`, { user });
      const work = await import('./progen-media-work');
      const mock = result.simulated || getProgenFlowConfig().mockMedia || !result.asset_url;
      const aspect = task.base.aspect;
      if (task.media === 'image' || task.clips.length === 1) {
        const url = mock ? await work.mockMediaUrl({ media: task.media, aspect, seconds: task.clips[0] }) : result.asset_url!;
        await work.forgetClipStarts(task.seed, 1);
        return { status: 'succeeded', output: { taskId, result_url: url, progress: 100 } };
      }
      // A chained clip finished: keep it, then start the next from its last frame, or stitch.
      if (task.done.length > index) return { status: 'processing', output: { taskId, progress: progress(100) } };
      const clip = await work.saveClip({ name: `${task.seed}-${index}`, url: mock ? null : result.asset_url, aspect, seconds: task.clips[index] });
      task.done.push(clip);
      if (task.done.length < task.clips.length) {
        const frame = await work.lastFrameReference(user, clip);
        await this.startClip(user, task, frame);
        return { status: 'processing', output: { taskId: encodeTask(task), progress: progress(100) } };
      }
      const stitched = await work.stitchClips(task.done);
      await work.forgetClipStarts(task.seed, task.clips.length);
      return { status: 'succeeded', output: { taskId: encodeTask(task), result_url: stitched, progress: 100, clips: task.clips.length } };
    } catch (error) {
      if (error instanceof ProgenServiceError && error.status === 409) return { status: 'processing', output: { taskId } };
      if (error instanceof ProgenServiceError && error.status === 404) return failed('This generation was not found in proGen.');
      if (error instanceof ProgenServiceError) return failed(error.message);
      throw error;
    }
  }
}
