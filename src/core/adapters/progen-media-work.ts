import { execFile } from 'node:child_process';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { getBeatDesignDataRoot } from '@/config/data-root';
import { isApprovedProgenMediaUrl } from '@/lib/progen/progen-media-url';
import type { ProgenAspect, ProgenMedia } from '@/lib/progen/progen-pricing';
import { uploadProgenReference } from '@/lib/progen/progen-service';

const run = promisify(execFile);
const ffmpeg = () => process.env.BEATDESIGN_FFMPEG || 'ffmpeg';
const SIZE: Record<ProgenAspect, [number, number]> = { '16:9': [640, 360], '9:16': [360, 640], '1:1': [512, 512] };
const MAX_CLIP_BYTES = 200 * 1024 * 1024;
export const STITCH_NAME = /^stitched-[0-9a-f-]{36}\.mp4$/;
const CLIP_NAME = /^[0-9a-f-]{36}-\d{1,2}$/;

const startFile = (seed: string, index: number) => {
  if (!CLIP_NAME.test(`${seed}-${index}`)) throw new Error('Bad clip name.');
  return join(chainDir(), `start-${seed}-${index}.txt`);
};

/** The proGen workflow already started for this clip, if any. */
export async function recordedClipStart(seed: string, index: number) {
  try {
    return (await readFile(startFile(seed, index), 'utf8')).trim() || null;
  } catch {
    return null;
  }
}

/** Drop a finished or failed generation's clip-start records. */
export async function forgetClipStarts(seed: string, clips: number) {
  await Promise.all(Array.from({ length: clips }, (_, i) => rm(startFile(seed, i), { force: true })));
}

/** Record a clip start; a second record for the same clip fails instead of overwriting. */
export async function recordClipStart(seed: string, index: number, workflowId: string) {
  await mkdir(chainDir(), { recursive: true, mode: 0o700 });
  await writeFile(startFile(seed, index), workflowId, { flag: 'wx', mode: 0o600 });
}

/** Where chained clips and stitched videos wait for the asset pipeline (inside the customer's folder). */
export const chainDir = () => join(getBeatDesignDataRoot(), 'progen-chain');

async function mockFile(media: ProgenMedia, aspect: ProgenAspect, seconds: number, out: string) {
  const [w, h] = SIZE[aspect];
  const label = `drawtext=text='proGen preview':fontcolor=white:fontsize=${Math.round(h / 10)}:x=(w-tw)/2:y=(h-th)/2`;
  const source = `gradients=s=${w}x${h}:c0=0x3b2a55:c1=0x1a1a1f:speed=0.02:rate=24`;
  const args = media === 'image'
    ? ['-v', 'error', '-y', '-f', 'lavfi', '-i', source, '-vf', label, '-frames:v', '1', out]
    : ['-v', 'error', '-y', '-f', 'lavfi', '-i', source, '-vf', `${label},format=yuv420p`, '-t', String(Math.min(Math.max(seconds, 1), 15)),
       '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '32', '-movflags', '+faststart', out];
  await run(ffmpeg(), args, { timeout: 120_000 });
}

/** Isolated preview only: a small labelled placeholder instead of a real render, as a data URL. */
export async function mockMediaUrl({ media, aspect, seconds }: { media: ProgenMedia; aspect: ProgenAspect; seconds: number }) {
  const dir = await mkdtemp(join(tmpdir(), 'progen-flow-mock-'));
  const out = join(dir, media === 'image' ? 'mock.png' : 'mock.mp4');
  try {
    await mockFile(media, aspect, seconds, out);
    return `data:${media === 'image' ? 'image/png' : 'video/mp4'};base64,${(await readFile(out)).toString('base64')}`;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Keep one finished clip of a chain (proGen's result, or a placeholder in the preview). */
export async function saveClip({ name, url, aspect, seconds }: { name: string; url: string | null; aspect: ProgenAspect; seconds: number }) {
  if (!CLIP_NAME.test(name)) throw new Error('Bad clip name.');
  const dir = chainDir();
  await mkdir(dir, { recursive: true, mode: 0o700 });
  const path = join(dir, `clip-${name}.mp4`);
  if (!url) {
    await mockFile('video', aspect, seconds, path);
    return path;
  }
  if (!isApprovedProgenMediaUrl(url)) throw new Error('Clip URL is not an approved proGen media URL.');
  const response = await fetch(url, { signal: AbortSignal.timeout(180_000), redirect: 'error' });
  if (!response.ok) throw new Error(`Couldn’t download a finished clip (${response.status}).`);
  const bytes = Buffer.from(await response.arrayBuffer());
  if (bytes.length > MAX_CLIP_BYTES) throw new Error('A finished clip is too large.');
  await writeFile(path, bytes, { mode: 0o600 });
  return path;
}

/** The clip's last frame, uploaded to proGen so the next clip starts where this one ended. */
export async function lastFrameReference(userId: string, clipPath: string) {
  const dir = await mkdtemp(join(tmpdir(), 'progen-flow-frame-'));
  const out = join(dir, 'last.png');
  try {
    await run(ffmpeg(), ['-v', 'error', '-y', '-sseof', '-0.25', '-i', clipPath, '-frames:v', '1', '-update', '1', out], { timeout: 60_000 });
    return await uploadProgenReference(userId, await readFile(out), 'image/png');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

/** Join the chain's clips into one video; returns the progen-local: URL the asset pipeline saves. */
export async function stitchClips(clips: string[]) {
  const dir = chainDir();
  const name = `stitched-${globalThis.crypto.randomUUID()}.mp4`;
  const list = join(dir, `${name}.txt`);
  await writeFile(list, clips.map((c) => `file '${c.replace(/'/g, "'\\''")}'`).join('\n'), { mode: 0o600 });
  try {
    await run(ffmpeg(), ['-v', 'error', '-y', '-f', 'concat', '-safe', '0', '-i', list,
      '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '20', '-pix_fmt', 'yuv420p', '-c:a', 'aac', '-movflags', '+faststart', join(dir, name)],
      { timeout: 600_000 });
  } finally {
    await rm(list, { force: true });
    await Promise.all(clips.map((c) => rm(c, { force: true })));
  }
  return `progen-local:${name}`;
}

/** Bytes of a stitched video for the asset pipeline; the file is removed once read. */
export async function takeStitched(url: string): Promise<Blob> {
  const name = url.slice('progen-local:'.length);
  if (!STITCH_NAME.test(name)) throw new Error('Not a stitched proGen video.');
  const path = join(chainDir(), name);
  const bytes = await readFile(path);
  await rm(path, { force: true });
  return new Blob([new Uint8Array(bytes)], { type: 'video/mp4' });
}
