import { createDb } from './create-db';
import { appConfig } from '@/config';
import { getBeatDesignDatabaseUrl } from '@/config/data-root';

// One connection per database file: a single file locally, one per customer in hosted proGen Flow.
const dbInstances = new Map<string, Promise<any>>();

export const getLocalDatabaseUrl = () => process.env.BEATDESIGN_DATA_DIR?.trim()
  ? getBeatDesignDatabaseUrl()
  : appConfig.database_url;

export async function db() {
  const databaseUrl = getLocalDatabaseUrl();
  const existing = dbInstances.get(databaseUrl);
  if (existing) return existing;

  const instance = ensureProgenFlowDatabase(databaseUrl)
    .then(() => createDb({ database_url: databaseUrl }))
    .catch((error) => { dbInstances.delete(databaseUrl); throw error; });

  dbInstances.set(databaseUrl, instance);

  return instance;
}

/** A new hosted-Flow customer starts from the schema template built at image build time. */
async function ensureProgenFlowDatabase(databaseUrl: string) {
  if (process.env.PROGEN_FLOW !== '1') return;
  const { mkdir, copyFile, constants } = await import('node:fs/promises');
  const { dirname, resolve } = await import('node:path');
  const file = databaseUrl.replace(/^file:/, '');
  await mkdir(dirname(file), { recursive: true, mode: 0o700 });
  const template = resolve(process.env.BEATDESIGN_DATA_DIR!, 'template', 'local.db');
  await copyFile(template, file, constants.COPYFILE_EXCL).catch((error: NodeJS.ErrnoException) => {
    if (error.code !== 'EEXIST') throw error;
  });
}

export type { DbConfig } from './types';
export { createDb, closeDb } from './create-db';
