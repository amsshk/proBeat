import { execFile } from 'node:child_process';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { promisify } from 'node:util';

import { requireFlowUserId } from './flow-user';
import { uploadProgenReference } from './progen-service';

const run = promisify(execFile);

/**
 * A Flow reference image into proGen. proGen takes JPEG or PNG, so other image
 * types (WebP, GIF, ...) are converted to PNG first. Video and audio references
 * aren't supported by proGen generation.
 */
export async function uploadReferenceToProgen({ body, contentType }: { body: Blob; contentType: string }) {
  const userId = requireFlowUserId();
  if (!contentType.startsWith('image/')) {
    throw new Error('proGen uses an image as the first frame. Video and audio references aren’t supported.');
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
