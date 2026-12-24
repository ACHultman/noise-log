import { newArchive, packArchive, sha256Hex } from '../../src/core/archive.ts';
import type { Baseline, Incident } from '../../src/core/model.ts';
import { vancouver } from '../../src/core/rules/vancouver.ts';
import { baseline, capture, incident, level } from '../unit/fixtures.ts';

export const CLIP_BYTES = new Uint8Array(3000).map((_, i) => (i * 13) % 256);

/** A week of entries, built in Node and imported through the app's own import. */
export async function sampleBackup(): Promise<{
  zip: Buffer;
  incidents: Incident[];
  baselines: Baseline[];
}> {
  const baselines = [
    baseline('2026-03-01', '05:50', { capture: capture({ browser: 'Chrome 140 on Android' }) }),
  ];
  const incidents: Incident[] = [
    incident('2026-03-02', '06:02', 7, {
      note: 'Jackhammer, then a truck reversing.',
      effects: ['woke'],
      sourceDescription: 'the site across the lane',
      clip: {
        id: 'clip-0001',
        mime: 'audio/mp4',
        bytes: CLIP_BYTES.length,
        seconds: 30,
        sha256: await sha256Hex(CLIP_BYTES),
        offsetSeconds: 12,
      },
    }),
    incident('2026-03-03', '23:10', 80, {
      category: 'music',
      level: level({ leqA: -45, leqC: -29, lafMax: -38, seconds: 4800 }),
      loudness: 4,
    }),
    incident('2026-03-05', '06:15', 30, { capture: capture({ autoGainControl: true }) }),
    incident('2026-03-08', '09:15', 20, {
      kind: 'manual',
      level: null,
      capture: null,
      timesEstimated: true,
      note: '<b>Drilling</b> & "banging"',
    }),
  ];
  const archive = newArchive(
    {
      profile: {
        name: 'A. Tenant',
        address: '302 - 1234 Example St',
        jurisdiction: 'ca-bc-vancouver',
      },
      incidents,
      baselines,
      calibration: null,
    },
    '0.1.0',
    new Date('2026-03-09T17:00:00Z'),
  );
  const zip = packArchive(
    archive,
    [{ id: 'clip-0001', mime: 'audio/mp4', data: CLIP_BYTES }],
    vancouver,
    new Date('2026-03-09T17:00:00Z'),
  );
  return { zip: Buffer.from(zip), incidents, baselines };
}
