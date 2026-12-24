// Prints how far the digital weighting filters are from the IEC 61672-1
// curves at each sample rate. The unit tests assert the same numbers; this is
// the table for docs/measurement.md.
import { aFilterDb, aWeightingDb, cFilterDb, cWeightingDb } from '../src/core/dsp/weighting.ts';

const THIRD_OCTAVES = Array.from({ length: 34 }, (_, i) => 1000 * 10 ** ((i - 20) / 10));
const RATES = [16000, 22050, 32000, 44100, 48000, 88200, 96000, 192000];

console.log(
  '| Sample rate | A: worst error 10 Hz to 10 kHz | A: worst to 20 kHz | C: worst to 10 kHz | C: worst to 20 kHz |',
);
console.log('| --- | --- | --- | --- | --- |');
for (const rate of RATES) {
  const worst = (
    digital: (f: number, r: number) => number,
    analogue: (f: number) => number,
    top: number,
  ) => {
    let w = 0;
    for (const f of THIRD_OCTAVES) {
      if (f > top * 1.01 || f > 0.45 * rate) continue;
      w = Math.max(w, Math.abs(digital(f, rate) - analogue(f)));
    }
    return w.toFixed(3) + ' dB';
  };
  console.log(
    `| ${rate} Hz | ${worst(aFilterDb, aWeightingDb, 10000)} | ${worst(aFilterDb, aWeightingDb, 20000)} | ${worst(cFilterDb, cWeightingDb, 10000)} | ${worst(cFilterDb, cWeightingDb, 20000)} |`,
  );
}
