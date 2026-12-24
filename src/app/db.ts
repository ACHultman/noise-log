import type { Baseline, Calibration, Incident, Profile } from '../core/model.ts';

/**
 * Everything the app keeps, in IndexedDB on this device.
 *   incidents  one record per incident, keyed by id
 *   baselines  quiet-room recordings (levels only)
 *   clips      audio the user chose to keep: { id, mime, data: ArrayBuffer }
 *   kv         settings and small single values
 */
const DB_NAME = 'noise-log';
const DB_VERSION = 1;

export class StorageError extends Error {
  override name = 'StorageError';
  constructor(
    message: string,
    readonly full = false,
  ) {
    super(message);
  }
}

export interface StoredClip {
  id: string;
  mime: string;
  data: ArrayBuffer;
}

export type Theme = 'auto' | 'dark' | 'light';

export interface Settings {
  theme: Theme;
  lastPlace: string;
  lastWindows: 'closed' | 'open' | 'unknown';
  /** When a backup was last downloaded, ISO UTC. */
  lastExportUtc: string | null;
  /** How many incidents existed at that export. */
  lastExportCount: number;
  /** A coarse area for the contribution-format preview. Empty means not given. */
  area: string;
  profile: Profile;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'auto',
  lastPlace: '',
  lastWindows: 'unknown',
  lastExportUtc: null,
  lastExportCount: 0,
  area: '',
  profile: { name: '', address: '', jurisdiction: 'ca-bc-vancouver' },
};

let opening: Promise<IDBDatabase> | null = null;

function open(): Promise<IDBDatabase> {
  opening ??= new Promise<IDBDatabase>((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(
        new StorageError(
          'This browser has no storage for web apps (IndexedDB). Private browsing modes sometimes switch it off.',
        ),
      );
      return;
    }
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      for (const store of ['incidents', 'baselines', 'clips']) {
        if (!db.objectStoreNames.contains(store)) db.createObjectStore(store, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
    };
    request.onsuccess = () => {
      const db = request.result;
      // Another tab upgrading the schema must not be blocked by this one.
      db.onversionchange = () => {
        db.close();
        opening = null;
      };
      resolve(db);
    };
    request.onerror = () => {
      opening = null;
      reject(
        new StorageError(
          `Storage could not be opened: ${request.error?.message ?? 'unknown error'}.`,
        ),
      );
    };
    request.onblocked = () => {
      reject(
        new StorageError(
          'Storage is being upgraded in another tab. Close other tabs of this app and reload.',
        ),
      );
    };
  });
  return opening;
}

function wrap(error: DOMException | null): StorageError {
  if (error?.name === 'QuotaExceededError') {
    return new StorageError(
      'The device is out of storage for this app. Nothing was lost, but this was not saved. Download a backup, then delete old clips or entries.',
      true,
    );
  }
  return new StorageError(`Storage failed: ${error?.message ?? 'unknown error'}.`);
}

async function tx<T>(
  stores: string[],
  mode: IDBTransactionMode,
  run: (t: IDBTransaction) => IDBRequest<T> | null,
): Promise<T | undefined> {
  const db = await open();
  return new Promise<T | undefined>((resolve, reject) => {
    const t = db.transaction(stores, mode);
    let request: IDBRequest<T> | null = null;
    try {
      request = run(t);
    } catch (error) {
      reject(wrap(error instanceof DOMException ? error : null));
      return;
    }
    t.oncomplete = () => {
      resolve(request?.result);
    };
    t.onerror = () => {
      reject(wrap(t.error));
    };
    t.onabort = () => {
      reject(wrap(t.error));
    };
  });
}

const byStartDesc = <T extends { startUtc: string }>(a: T, b: T): number =>
  b.startUtc.localeCompare(a.startUtc);

export async function listIncidents(): Promise<Incident[]> {
  const all =
    (await tx<Incident[]>(['incidents'], 'readonly', (t) => t.objectStore('incidents').getAll())) ??
    [];
  return all.sort(byStartDesc);
}

export async function getIncident(id: string): Promise<Incident | null> {
  return (
    (await tx<Incident | undefined>(['incidents'], 'readonly', (t) =>
      t.objectStore('incidents').get(id),
    )) ?? null
  );
}

/** Save an incident, and its clip in the same transaction so one never exists without the other. */
export async function putIncident(incident: Incident, clip?: StoredClip): Promise<void> {
  await tx(['incidents', 'clips'], 'readwrite', (t) => {
    if (clip !== undefined) t.objectStore('clips').put(clip);
    return t.objectStore('incidents').put(incident);
  });
}

export async function deleteIncident(incident: Incident): Promise<void> {
  await tx(['incidents', 'clips'], 'readwrite', (t) => {
    if (incident.clip !== null) t.objectStore('clips').delete(incident.clip.id);
    return t.objectStore('incidents').delete(incident.id);
  });
}

/** Delete an incident's audio and keep the incident. */
export async function deleteClip(incident: Incident): Promise<Incident> {
  if (incident.clip === null) return incident;
  const clipId = incident.clip.id;
  const updated: Incident = { ...incident, clip: null, editedUtc: new Date().toISOString() };
  await tx(['incidents', 'clips'], 'readwrite', (t) => {
    t.objectStore('clips').delete(clipId);
    return t.objectStore('incidents').put(updated);
  });
  return updated;
}

export async function getClip(id: string): Promise<StoredClip | null> {
  return (
    (await tx<StoredClip | undefined>(['clips'], 'readonly', (t) =>
      t.objectStore('clips').get(id),
    )) ?? null
  );
}

export async function listBaselines(): Promise<Baseline[]> {
  const all =
    (await tx<Baseline[]>(['baselines'], 'readonly', (t) => t.objectStore('baselines').getAll())) ??
    [];
  return all.sort(byStartDesc);
}

export async function putBaseline(baseline: Baseline): Promise<void> {
  await tx(['baselines'], 'readwrite', (t) => t.objectStore('baselines').put(baseline));
}

export async function deleteBaseline(id: string): Promise<void> {
  await tx(['baselines'], 'readwrite', (t) => t.objectStore('baselines').delete(id));
}

async function kvGet<T>(key: string): Promise<T | null> {
  return (
    (await tx<T | undefined>(
      ['kv'],
      'readonly',
      (t) => t.objectStore('kv').get(key) as IDBRequest<T | undefined>,
    )) ?? null
  );
}

async function kvSet(key: string, value: unknown): Promise<void> {
  await tx(['kv'], 'readwrite', (t) => t.objectStore('kv').put(value, key));
}

export async function getSettings(): Promise<Settings> {
  const stored = await kvGet<Partial<Settings>>('settings');
  return {
    ...DEFAULT_SETTINGS,
    ...stored,
    profile: { ...DEFAULT_SETTINGS.profile, ...stored?.profile },
  };
}

export async function updateSettings(patch: Partial<Settings>): Promise<Settings> {
  const next = { ...(await getSettings()), ...patch };
  await kvSet('settings', next);
  return next;
}

export async function getCalibration(): Promise<Calibration | null> {
  return kvGet<Calibration>('calibration');
}

export async function setCalibration(calibration: Calibration | null): Promise<void> {
  await kvSet('calibration', calibration);
}

/**
 * What the shared-map screens keep on this device: the secret that proves which
 * shared records are this device's, and the list of what was sent. Read and
 * written only by src/app/crowd, which exists only in a build with a backend.
 * It is not part of a backup.
 */
export async function getCrowdState<T>(): Promise<T | null> {
  return kvGet<T>('crowd');
}

export async function setCrowdState(state: unknown): Promise<void> {
  if (state === null) await tx(['kv'], 'readwrite', (t) => t.objectStore('kv').delete('crowd'));
  else await kvSet('crowd', state);
}

/** Replace or merge the whole log from an imported archive, in one transaction. */
export async function importAll(
  data: {
    incidents: Incident[];
    baselines: Baseline[];
    clips: StoredClip[];
    calibration: Calibration | null;
  },
  mode: 'merge' | 'replace',
): Promise<void> {
  await tx(['incidents', 'baselines', 'clips', 'kv'], 'readwrite', (t) => {
    if (mode === 'replace') {
      t.objectStore('incidents').clear();
      t.objectStore('baselines').clear();
      t.objectStore('clips').clear();
    }
    for (const clip of data.clips) t.objectStore('clips').put(clip);
    for (const baseline of data.baselines) t.objectStore('baselines').put(baseline);
    for (const incident of data.incidents) t.objectStore('incidents').put(incident);
    if (data.calibration !== null && mode === 'replace')
      t.objectStore('kv').put(data.calibration, 'calibration');
    return null;
  });
}

/** Delete everything this app has stored on this device. */
export async function deleteEverything(): Promise<void> {
  await tx(['incidents', 'baselines', 'clips', 'kv'], 'readwrite', (t) => {
    t.objectStore('incidents').clear();
    t.objectStore('baselines').clear();
    t.objectStore('clips').clear();
    t.objectStore('kv').clear();
    return null;
  });
}

export interface StorageStatus {
  usedBytes: number | null;
  quotaBytes: number | null;
  /** true: the browser has promised not to evict this data on its own. */
  persistent: boolean | null;
}

export async function storageStatus(): Promise<StorageStatus> {
  const manager = navigator.storage as StorageManager | undefined;
  if (manager === undefined) return { usedBytes: null, quotaBytes: null, persistent: null };
  let estimate: StorageEstimate = {};
  let persistent: boolean | null = null;
  try {
    estimate = await manager.estimate();
    persistent = await manager.persisted();
  } catch {
    // Some private modes throw. Unknown is an honest answer.
  }
  return { usedBytes: estimate.usage ?? null, quotaBytes: estimate.quota ?? null, persistent };
}

/** Ask the browser not to evict the log. It may say no; the app works either way. */
export async function requestPersistence(): Promise<boolean | null> {
  try {
    return await navigator.storage.persist();
  } catch {
    return null;
  }
}
