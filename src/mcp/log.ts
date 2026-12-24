import { readFile, stat } from 'node:fs/promises';

import { unpackArchive } from '../core/archive.ts';
import { type Archive, ArchiveError } from '../core/model.ts';

/** A failure the person can fix: a wrong path, a file that is not a backup. */
export class LogError extends Error {
  override name = 'LogError';
}

/** A backup with a year of 30-second clips is tens of megabytes. Past this, something is wrong. */
export const MAX_BYTES = 256 * 1024 * 1024;

export interface LoadedLog {
  path: string;
  archive: Archive;
  /** When the file was last written, ISO 8601 UTC. */
  modifiedUtc: string;
}

/**
 * Reads the exported log from disk. It is read again on every call, so a
 * fresh export is picked up without restarting anything. Nothing is written,
 * ever: this module has no write path.
 */
export async function loadLog(path: string | undefined): Promise<LoadedLog> {
  if (path === undefined || path === '') {
    throw new LogError(
      'No log file is configured. Export a backup from the app (Report, then "Download a backup"), and start this server with --file /path/to/noise-log-backup.zip or with NOISE_LOG_FILE set to that path.',
    );
  }
  let info;
  try {
    info = await stat(path);
  } catch {
    throw new LogError(
      `There is no file at ${path}. Export a backup from the app and point --file or NOISE_LOG_FILE at it.`,
    );
  }
  if (!info.isFile())
    throw new LogError(
      `${path} is not a file. Point --file or NOISE_LOG_FILE at the backup .zip or at noise-log.json.`,
    );
  if (info.size > MAX_BYTES)
    throw new LogError(
      `${path} is ${Math.round(info.size / 1e6)} MB, which is larger than any backup this app writes.`,
    );
  try {
    const { archive } = await unpackArchive(new Uint8Array(await readFile(path)));
    return { path, archive, modifiedUtc: info.mtime.toISOString() };
  } catch (error) {
    if (error instanceof ArchiveError || (error instanceof Error && error.name === 'ZipError')) {
      throw new LogError(`${path} could not be read as a noise-log backup: ${error.message}`);
    }
    throw error;
  }
}
