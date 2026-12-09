const resolveServerPath = (...segments: string[]) => {
  if (typeof process.getBuiltinModule !== 'function') {
    throw new Error('BeatDesign data paths are only available in the local Node runtime.');
  }
  const path = process.getBuiltinModule('node:path') as typeof import('node:path');
  return path.resolve(...segments);
};

/**
 * Hosted proGen Flow keeps each customer's projects, media and database in their
 * own folder under BEATDESIGN_DATA_DIR/users/<proGen user id>. The id comes from
 * the request context (src/lib/progen/flow-user.ts); without one, data access
 * fails rather than falling back to a shared folder.
 */
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export const getProgenFlowUserFolder = (): string[] | null => {
  if (typeof process === 'undefined' || process.env?.PROGEN_FLOW !== '1') return null;
  const read = (globalThis as { __progenFlowUserId?: () => string | undefined }).__progenFlowUserId;
  const userId = read?.();
  if (!userId || !UUID.test(userId)) throw new Error('No proGen Flow customer for this request.');
  if (!process.env.BEATDESIGN_DATA_DIR?.trim()) throw new Error('BEATDESIGN_DATA_DIR is required for proGen Flow.');
  return ['users', userId];
};

export const getBeatDesignDataRoot = (
  workspaceRoot = process.cwd(),
  configuredRoot = process.env.BEATDESIGN_DATA_DIR?.trim()
) => {
  const userFolder = getProgenFlowUserFolder();
  if (userFolder) return resolveServerPath(configuredRoot!, ...userFolder);
  return configuredRoot
    ? resolveServerPath(configuredRoot)
    : resolveServerPath(workspaceRoot, 'data');
};

export const getBeatDesignDatabaseUrl = (
  workspaceRoot = process.cwd(),
  configuredRoot = process.env.BEATDESIGN_DATA_DIR?.trim()
) => {
  const userFolder = getProgenFlowUserFolder();
  if (userFolder) return `file:${resolveServerPath(configuredRoot!, ...userFolder, 'local.db')}`;
  return configuredRoot
    ? `file:${resolveServerPath(configuredRoot, 'local.db')}`
    : 'file:data/local.db';
};
