import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import type { Aspect } from './progen-adapter';

const run = promisify(execFile);

const SIZE: Record<Aspect, [number, number]> = { '16:9': [640, 360], '9:16': [360, 640], '1:1': [512, 512] };

/** Isolated preview only: a small labelled placeholder instead of a real render. */
export async function mockMedia({ media, aspect, seconds }: { media: 'image' | 'video'; aspect: Aspect; seconds: number }) {
  const [w, h] = SIZE[aspect];
  const ffmpeg = process.env.BEATDESIGN_FFMPEG || 'ffmpeg';
  const dir = await mkdtemp(join(tmpdir(), 'progen-flow-mock-'));
  const out = join(dir, media === 'image' ? 'mock.png' : 'mock.mp4');
  const label = `drawtext=text='proGen preview':fontcolor=white:fontsize=${Math.round(h / 10)}:x=(w-tw)/2:y=(h-th)/2`;
  const source = `gradients=s=${w}x${h}:c0=0x3b2a55:c1=0x1a1a1f:speed=0.02:rate=24`;
  const args = media === 'image'
    ? ['-v', 'error', '-f', 'lavfi', '-i', source, '-vf', label, '-frames:v', '1', out]
    : ['-v', 'error', '-f', 'lavfi', '-i', source, '-vf', `${label},format=yuv420p`, '-t', String(Math.min(Math.max(seconds, 1), 15)),
       '-c:v', 'libx264', '-preset', 'veryfast', '-crf', '32', '-movflags', '+faststart', out];
  try {
    await run(ffmpeg, args, { timeout: 60_000 });
    const bytes = await readFile(out);
    return `data:${media === 'image' ? 'image/png' : 'video/mp4'};base64,${bytes.toString('base64')}`;
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
