// Writes examples/sample-log.json: a made-up month of entries, for trying the
// report and the MCP server without a phone. Every figure in it is invented.
import { writeFileSync } from 'node:fs';

import { newArchive } from '../src/core/archive.ts';
import type { Incident } from '../src/core/model.ts';
import { baseline, capture, incident, level } from '../test/unit/fixtures.ts';

const site = 'the building site across the lane';
const rows: [string, string, number, Partial<Incident>][] = [
  [
    '2026-03-02',
    '06:02',
    7,
    {
      note: 'Jackhammer, then a truck reversing.',
      effects: ['woke'],
      sourceDescription: site,
      place: 'Bedroom',
    },
  ],
  [
    '2026-03-03',
    '06:20',
    35,
    { note: 'Concrete saw.', effects: ['woke'], sourceDescription: site, place: 'Bedroom' },
  ],
  [
    '2026-03-03',
    '23:10',
    80,
    {
      category: 'music',
      level: level({ leqA: -45, leqC: -29, lafMax: -38, seconds: 4800 }),
      loudness: 4,
      note: 'Bass through the floor.',
      effects: ['no-sleep'],
      sourceDescription: 'the unit below',
      place: 'Bedroom',
    },
  ],
  [
    '2026-03-05',
    '06:15',
    30,
    {
      note: 'Excavator.',
      sourceDescription: site,
      place: 'Bedroom',
      level: level({ leqA: -18, lafMax: -6 }),
    },
  ],
  [
    '2026-03-07',
    '08:40',
    50,
    { note: 'Hammering. Saturday.', sourceDescription: site, place: 'Kitchen', windows: 'open' },
  ],
  [
    '2026-03-08',
    '09:15',
    20,
    {
      kind: 'manual',
      level: null,
      capture: null,
      timesEstimated: true,
      note: 'Drilling. Written down after breakfast.',
      sourceDescription: site,
    },
  ],
  [
    '2026-03-10',
    '12:30',
    45,
    {
      note: 'Pile driving at midday.',
      sourceDescription: site,
      place: 'Living room',
      effects: ['no-work'],
    },
  ],
  [
    '2026-03-11',
    '22:40',
    55,
    {
      category: 'music',
      level: level({ leqA: -47, leqC: -33, lafMax: -40, seconds: 3300 }),
      loudness: 3,
      sourceDescription: 'the unit below',
      place: 'Bedroom',
    },
  ],
  [
    '2026-03-14',
    '01:10',
    25,
    {
      category: 'voices',
      level: level({ leqA: -36, leqC: -34, lafMax: -22, seconds: 1500 }),
      note: 'Shouting on the patio.',
      sourceDescription: 'the bar patio on the corner',
      place: 'Bedroom',
      windows: 'open',
    },
  ],
  [
    '2026-03-16',
    '06:05',
    40,
    {
      note: 'Truck idling, then the saw.',
      effects: ['woke'],
      sourceDescription: site,
      place: 'Bedroom',
    },
  ],
  [
    '2026-03-17',
    '06:10',
    12,
    {
      capture: capture({ autoGainControl: true }),
      note: 'Logged on the tablet.',
      sourceDescription: site,
    },
  ],
  [
    '2026-03-21',
    '23:30',
    95,
    {
      category: 'music',
      level: level({ leqA: -44, leqC: -27, lafMax: -37, seconds: 5700 }),
      loudness: 4,
      effects: ['no-sleep'],
      sourceDescription: 'the unit below',
      place: 'Bedroom',
    },
  ],
  [
    '2026-03-24',
    '06:00',
    60,
    { note: 'From 6 sharp.', effects: ['woke'], sourceDescription: site, place: 'Bedroom' },
  ],
  [
    '2026-03-28',
    '14:00',
    15,
    {
      category: 'animals',
      kind: 'manual',
      level: null,
      capture: null,
      timesEstimated: true,
      note: 'Dog barking in the yard next door.',
    },
  ],
];

// Daylight time began in Vancouver on 8 March 2026.
const incidents = rows.map(([date, time, minutes, patch], i) => ({
  ...incident(date, time, minutes, {
    ...patch,
    utcOffsetMinutes: date >= '2026-03-08' ? -420 : -480,
  }),
  id: `example-${String(i + 1).padStart(2, '0')}`,
}));
const archive = newArchive(
  {
    profile: {
      name: 'Sample Tenant (invented data)',
      address: 'Unit 302, an invented address',
      jurisdiction: 'ca-bc-vancouver',
    },
    incidents,
    baselines: [{ ...baseline('2026-03-01', '05:50'), id: 'example-baseline' }],
    calibration: null,
  },
  '0.1.0',
  new Date('2026-04-01T17:00:00Z'),
);
writeFileSync(
  new URL('../examples/sample-log.json', import.meta.url),
  `${JSON.stringify(archive, null, 2)}\n`,
);
console.log(`examples/sample-log.json: ${incidents.length} entries`);
