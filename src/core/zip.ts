/**
 * A ZIP writer and reader that does the least a backup needs: stored
 * (uncompressed) entries, UTF-8 names, no ZIP64. The audio clips are already
 * compressed and the JSON is small, so compression would buy little and cost
 * a dependency. Any unzip tool opens the result.
 */

export interface ZipEntry {
  name: string;
  data: Uint8Array;
  /** Modification time. Defaults to the time the archive is written. */
  date?: Date;
}

export class ZipError extends Error {
  override name = 'ZipError';
}

const CRC_TABLE = (() => {
  const table = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    table[n] = c >>> 0;
  }
  return table;
})();

export function crc32(data: Uint8Array): number {
  let c = 0xffffffff;
  for (let i = 0; i < data.length; i++) {
    c = (CRC_TABLE[(c ^ (data[i] as number)) & 0xff] as number) ^ (c >>> 8);
  }
  return (c ^ 0xffffffff) >>> 0;
}

function dosTime(date: Date): { time: number; day: number } {
  const year = Math.max(1980, date.getFullYear());
  return {
    time: (date.getHours() << 11) | (date.getMinutes() << 5) | (date.getSeconds() >> 1),
    day: ((year - 1980) << 9) | ((date.getMonth() + 1) << 5) | date.getDate(),
  };
}

const MAX_ZIP = 0xfffffffe;

export function zip(entries: readonly ZipEntry[], now = new Date()): Uint8Array {
  const encoder = new TextEncoder();
  const names = entries.map((e) => encoder.encode(e.name));
  const seen = new Set<string>();
  let size = 22;
  entries.forEach((e, i) => {
    if (e.name === '' || e.name.startsWith('/') || e.name.split('/').includes('..')) {
      throw new ZipError(`Refusing the entry name ${JSON.stringify(e.name)}.`);
    }
    if (seen.has(e.name)) throw new ZipError(`Two entries are both named ${e.name}.`);
    seen.add(e.name);
    size += 30 + 46 + 2 * (names[i] as Uint8Array).length + e.data.length;
  });
  if (size > MAX_ZIP || entries.length > 0xfffe) {
    throw new ZipError(
      'The archive would be over 4 GB or 65 534 files, which this writer does not do.',
    );
  }

  const out = new Uint8Array(size);
  const view = new DataView(out.buffer);
  const offsets: number[] = [];
  const crcs: number[] = [];
  let at = 0;

  entries.forEach((e, i) => {
    const name = names[i] as Uint8Array;
    const { time, day } = dosTime(e.date ?? now);
    const crc = crc32(e.data);
    offsets.push(at);
    crcs.push(crc);
    view.setUint32(at, 0x04034b50, true);
    view.setUint16(at + 4, 20, true); // version needed
    view.setUint16(at + 6, 0x0800, true); // names are UTF-8
    view.setUint16(at + 8, 0, true); // stored
    view.setUint16(at + 10, time, true);
    view.setUint16(at + 12, day, true);
    view.setUint32(at + 14, crc, true);
    view.setUint32(at + 18, e.data.length, true);
    view.setUint32(at + 22, e.data.length, true);
    view.setUint16(at + 26, name.length, true);
    view.setUint16(at + 28, 0, true);
    out.set(name, at + 30);
    out.set(e.data, at + 30 + name.length);
    at += 30 + name.length + e.data.length;
  });

  const directory = at;
  entries.forEach((e, i) => {
    const name = names[i] as Uint8Array;
    const { time, day } = dosTime(e.date ?? now);
    view.setUint32(at, 0x02014b50, true);
    view.setUint16(at + 4, 20, true); // made by
    view.setUint16(at + 6, 20, true); // needed
    view.setUint16(at + 8, 0x0800, true);
    view.setUint16(at + 10, 0, true);
    view.setUint16(at + 12, time, true);
    view.setUint16(at + 14, day, true);
    view.setUint32(at + 16, crcs[i] as number, true);
    view.setUint32(at + 20, e.data.length, true);
    view.setUint32(at + 24, e.data.length, true);
    view.setUint16(at + 28, name.length, true);
    // extra, comment, disk, internal attrs, external attrs: all zero
    view.setUint32(at + 42, offsets[i] as number, true);
    out.set(name, at + 46);
    at += 46 + name.length;
  });

  view.setUint32(at, 0x06054b50, true);
  view.setUint16(at + 8, entries.length, true);
  view.setUint16(at + 10, entries.length, true);
  view.setUint32(at + 12, at - directory, true);
  view.setUint32(at + 16, directory, true);
  return out;
}

/**
 * Read a ZIP. Reads stored entries only, which is all this app writes; a
 * compressed entry is reported by name and refused, not silently skipped.
 * Every CRC is checked.
 */
export function unzip(bytes: Uint8Array): ZipEntry[] {
  const view = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength);
  let end = -1;
  for (let i = bytes.length - 22; i >= Math.max(0, bytes.length - 22 - 0xffff); i--) {
    if (view.getUint32(i, true) === 0x06054b50) {
      end = i;
      break;
    }
  }
  if (end < 0) throw new ZipError('This is not a ZIP file, or it was cut short.');
  const count = view.getUint16(end + 10, true);
  let at = view.getUint32(end + 16, true);
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const entries: ZipEntry[] = [];
  try {
    for (let i = 0; i < count; i++) {
      if (view.getUint32(at, true) !== 0x02014b50)
        throw new ZipError('The ZIP directory is damaged.');
      const method = view.getUint16(at + 10, true);
      const crc = view.getUint32(at + 16, true);
      const packed = view.getUint32(at + 20, true);
      const size = view.getUint32(at + 24, true);
      const nameLength = view.getUint16(at + 28, true);
      const extraLength = view.getUint16(at + 30, true);
      const commentLength = view.getUint16(at + 32, true);
      const local = view.getUint32(at + 42, true);
      const name = decoder.decode(bytes.subarray(at + 46, at + 46 + nameLength));
      at += 46 + nameLength + extraLength + commentLength;
      if (name.endsWith('/')) continue;
      if (name.startsWith('/') || name.split('/').includes('..')) {
        throw new ZipError(
          `The ZIP has an entry named ${JSON.stringify(name)}, which this app will not read.`,
        );
      }
      if (method !== 0 || packed !== size) {
        throw new ZipError(
          `${name} is compressed. This app reads the archives it writes, which are not compressed. If you unzipped and re-zipped the backup, import the noise-log.json inside it instead.`,
        );
      }
      if (view.getUint32(local, true) !== 0x04034b50) throw new ZipError('The ZIP is damaged.');
      const start =
        local + 30 + view.getUint16(local + 26, true) + view.getUint16(local + 28, true);
      if (start + size > bytes.length) throw new ZipError('The ZIP was cut short.');
      const data = bytes.slice(start, start + size);
      if (crc32(data) !== crc)
        throw new ZipError(`${name} is damaged: its checksum does not match.`);
      entries.push({ name, data });
    }
  } catch (error) {
    if (error instanceof ZipError) throw error;
    throw new ZipError('The ZIP is damaged.');
  }
  return entries;
}
