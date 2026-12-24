# How it measures

This is the long version of the "What the level means" card in the app.

## What is computed

The browser hands the app a stream of samples between -1 and 1. Nobody knows what sound pressure a sample of 0.1 stands for: that depends on the microphone, the phone, the operating system and the browser. So every figure inside the app is in dBFS, decibels relative to full scale, and every figure shown to a person is a difference between two of those.

All of it runs in an `AudioWorklet` (`src/app/audio/meter.worklet.ts`), on the audio thread, in 64-bit floats. The worklet is a thin wrapper around `LevelMeter` in `src/core/dsp/meter.ts`, which is plain TypeScript with no browser in it, so the same code runs under the unit tests.

| Figure                   | What it is                                                                                                                                               |
| ------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| LAeq                     | Energy average of the A-weighted signal over the entry                                                                                                   |
| LCeq                     | The same, C-weighted. C keeps the bass that A discounts                                                                                                  |
| LZeq                     | The same, unweighted, after a 5 Hz DC blocker                                                                                                            |
| LAFmax                   | Highest A-weighted level with fast (125 ms) exponential time weighting                                                                                   |
| L10, L50, L90            | Levels exceeded 10, 50 and 90 percent of the time, from a 0.1 dB histogram of the fast level sampled 100 times a second, after half a second of settling |
| Octave bands             | 31.5 Hz to 8 kHz, from Hann-windowed FFTs about 170 ms long with 50 percent overlap, power shared between bands at the edges                             |
| Peak and clipped samples | Largest sample, and how many reached 0.999 of full scale                                                                                                 |
| Trace                    | LAeq and LCeq for each second, which is what the plot on an entry draws                                                                                  |

### The weighting filters

A and C weighting are defined in IEC 61672-1 as analogue responses with poles at 20.6 Hz, 107.7 Hz, 737.9 Hz and 12194 Hz. `src/core/dsp/weighting.ts` computes the pole frequencies from the standard's own formula and builds digital filters for whatever sample rate the phone gives:

- the high-pass sections by bilinear transform with frequency pre-warping, which is exact at the pole;
- the 12.2 kHz double pole by a first-order section whose gain is matched to the analogue curve at 1 kHz and near Nyquist. A bilinear transform would warp it badly at 44.1 and 48 kHz. The idea is from my earlier project too-loud; the code here is its own.

A filter built for the wrong rate is simply wrong, so nothing is hard-coded: the worklet reads `sampleRate` and builds its filters from it. Rates outside 8 to 384 kHz are refused.

## How I know the arithmetic is right

`npm run dsp-report` prints the worst error of the digital filters against the analogue curve, at third-octave points:

| Sample rate | A, 10 Hz to 10 kHz | A, to 20 kHz or 0.45 fs | C, 10 Hz to 10 kHz | C, to 20 kHz or 0.45 fs |
| ----------- | ------------------ | ----------------------- | ------------------ | ----------------------- |
| 16 kHz      | 0.115 dB           | 0.115 dB                | 0.144 dB           | 0.144 dB                |
| 22.05 kHz   | 0.206              | 0.206                   | 0.223              | 0.223                   |
| 32 kHz      | 0.226              | 0.336                   | 0.235              | 0.343                   |
| 44.1 kHz    | 0.113              | 0.459                   | 0.108              | 0.464                   |
| 48 kHz      | 0.075              | 0.290                   | 0.071              | 0.294                   |
| 88.2 kHz    | 0.006              | 0.014                   | 0.005              | 0.016                   |
| 96 kHz      | 0.004              | 0.010                   | 0.003              | 0.011                   |
| 192 kHz     | 0.001              | 0.001                   | 0.000              | 0.001                   |

For scale: the Class 1 tolerance in the 2002 edition of IEC 61672-1 is ±1.1 dB at 1 kHz and ±1.5 dB at 100 Hz, wider at the extremes. I read those from the Indian adoption of the standard (IS 15575), by OCR, and did not see the 2013 edition, so take the tolerance figures as approximate. The filter error is well inside them either way.

The unit tests (`test/unit/weighting.test.ts`, `test/unit/meter.test.ts`) then check:

- the analogue formula against the standard's table of nominal values, to 0.05 dB;
- 0 dB at 1 kHz at every rate;
- a running filter fed a sine, within 0.15 dB of the curve;
- a 1 kHz sine of amplitude 0.1 reads -23.0 dBFS on A, C and Z, at 16, 44.1 and 48 kHz, whatever the block size;
- a 63 Hz sine reads -26.2 dB on A and -0.8 dB on C relative to Z;
- Leq is an energy average, not an average of decibels;
- a 200 ms tone burst reads 1.0 dB below the steady level on fast weighting and a 50 ms burst 4.8 dB below, which are the figures the time constant predicts;
- L10, L50 and L90 of a signal that steps between two known levels;
- white noise rises 3 dB per octave band, pink noise is flat within 1 dB, a tone lands in the right band, and the bands sum to the total;
- DC is removed; silence and NaN do not poison the result; clipping is counted.

None of that says anything about a microphone. It says the arithmetic after the microphone is right.

## Why the result is shown as a difference

Two reasons, and they are the two sentences in the app.

A phone microphone is not calibrated, and the phone and browser may change its signal. So the app cannot know decibels of sound pressure. What it can know is how much louder the room was than when it is quiet, on the same phone in the same place, and that is what it reports.

The comparison is with a **quiet baseline**: 30 seconds recorded in Setup when the room is quiet. The reference is the baseline's LAeq. An entry is compared only with a baseline made with the same browser, the same microphone and the same processing settings, preferring the same room and the nearest time of day. With no usable baseline the entry is compared with its own L90, the level exceeded 90 percent of the time, and labelled so.

A difference under 3 dB is reported as "not clearly above". Entries are flagged when the browser left processing on or did not say, when the input clipped, when the capture was interrupted, when the entry is under 5 seconds, and when the signal is near digital silence.

"Low-frequency" is this app's own label for an entry whose C-weighted level is 10 dB or more above its A-weighted level. It is a convention for pointing at bass, not a criterion from any standard or by-law.

## The one case where a dB(A) figure appears

If the user owns a sound level meter, Setup lets them enter what it reads while the phone measures the same steady sound. That is a one-point calibration. After it, entries made with the same browser and microphone, with processing reported off, show "estimated N dB(A) ± U dB".

U is my own stated allowance, not a derived uncertainty: the root sum of squares of the reference meter's tolerance and 3 dB for the phone, rounded up, plus 2 dB when the entry is more than 20 dB away from the level it was calibrated at. The 3 dB is a judgement. Android's compatibility document asks for ±3 dB flatness from 100 Hz to 4 kHz on one audio path, and Chrome does not even use that path (see `phones-and-browsers.md`). One point cannot correct a frequency response, so the figure is best for sounds spectrally like the calibration sound.

It is labelled an estimate everywhere, and the report says it is not a certified measurement. Vancouver's by-law defines its limits as readings on "an ANSI or IEC Type 2 precision integrating meter that is calibrated for the measurement of sound", on slow response, at a defined point of reception. A phone on a windowsill is none of those.

## Time

Start and end are the phone's clock, stored in UTC with the offset and the zone name the phone reported. When online, the app compares the clock with the `Date` header of a request to its own site and records the difference. That header has one-second resolution, so this catches a clock that is minutes wrong, not one that is half a second wrong. Offline, the entry says the clock was not checked.
