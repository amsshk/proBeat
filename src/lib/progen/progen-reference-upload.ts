import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { requireFlowUserId } from './flow-user';
import { uploadProgenReference, uploadProgenReferenceVideo } from './progen-service';

const run = promisify(execFile);

/**
 * A Flow reference into proGen. Images (the first frame of a video): proGen takes JPEG
 * or PNG, so other image types (WebP, GIF, ...) are converted to PNG first. Videos (the
 * video to dub): MP4 goes as is, other video types are converted to MP4. No audio.
 */
export async function uploadReferenceToProgen({ body, contentType }: { body: Blob; contentType: string }) {
  const userId = requireFlowUserId();
  if (contentType.startsWith('video/')) return uploadVideo(userId, new Uint8Array(await body.arrayBuffer()), contentType);
  if (!contentType.startsWith('image/')) {
    throw new Error('proGen takes an image (first frame) or a video (to dub). Audio references aren’t supported.');
  }
  const bytes = new Uint8Array(await body.arrayBuffer());
  if (contentType === 'image/png' || contentType === 'image/jpeg') {
    return uploadProgenReference(userId, bytes, contentType);
  }
  const dir = await mkdtemp(join(tmpdir(), 'progen-flow-ref-'));
  try {
    await writeFile(join(dir, 'in'), bytes);
    await run(process.env.BEATDESIGN_FFMPEG || 'ffmpeg', ['-v', 'error', '-y', '-i', join(dir, 'in'), '-frames:v', '1', join(dir, 'out.png')], { timeout: 60_000 });
    return uploadProgenReference(userId, await readFile(join(dir, 'out.png')), 'image/png');
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}

async function uploadVideo(userId: string, bytes: Uint8Array, contentType: string) {
  // An MP4 starts with an ftyp box; anything else is converted once.
  const isMp4 = contentType === 'video/mp4' && bytes.length > 8 && String.fromCharCode(...bytes.subarray(4, 8)) === 'ftyp';
  if (isMp4) return uploadProgenReferenceVideo(userId, bytes);
  const dir = await mkdtemp(join(tmpdir(), 'progen-flow-dub-'));
  try {
    await writeFile(join(dir, 'in'), bytes);
    await run(process.env.BEATDESIGN_FFMPEG || 'ffmpeg', ['-v', 'error', '-y', '-i', join(dir, 'in'), '-c:v', 'libx264', '-pix_fmt', 'yuv420p',
      '-c:a', 'aac', '-movflags', '+faststart', join(dir, 'out.mp4')], { timeout: 300_000 });
    return uploadProgenReferenceVideo(userId, await readFile(join(dir, 'out.mp4')));
  } finally {
    await rm(dir, { recursive: true, force: true });
  }
}
