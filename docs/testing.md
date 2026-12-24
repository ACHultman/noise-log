# What was tested, and what was not

## No real phone was used

Everything in this repository was built and tested on a desktop. The audio that the tests feed in is synthetic. That is enough to show the arithmetic, the storage, the report and the user interface are right. It shows nothing about what a real microphone on a real phone delivers to a real browser.

## What the tests cover

**Unit tests** (`npm test`, vitest, 243 tests):

- the weighting filters against the IEC 61672-1 curve at eight sample rates;
- Leq, fast maximum, percentiles, octave bands, DC removal and clipping on sines, bursts, steps, white and pink noise;
- baseline choice, the wording of levels, and the calibration estimate with its allowance;
- night hours and construction hours, including Sundays, holidays, midnight crossings and daylight saving offsets;
- the rules data: every rule cited, schedules equal to the quoted hours, holidays on the right dates;
- the ZIP writer and reader (also read back by the system `unzip`), CSV with spreadsheet-formula defusing, the archive round trip, checksum mismatch, and a validator that rejects damaged or foreign files with a reason;
- the report: figures, wording, escaping of everything typed, method before figures, clips listed and not embedded, no absolute level without a calibration;
- the contribution record: exactly the documented fields and nothing typed by the user;
- the MCP server, in memory and as a compiled child process over stdio, in both protocol eras.
- the crowd record, the pseudonyms, the published figures and their thresholds, and the app's bookkeeping of what it has shared;
- the build switch: the app is built with and without a backend address, and the released build must contain no sending code, an unchanged policy and the demo banner.

**Browser tests** (`npm run e2e`, Playwright, Chromium, Firefox and WebKit at phone size):

- Two-tap logging end to end through the real AudioWorklet, with a synthesised 1 kHz tone at a known amplitude standing in for the microphone. The saved entry must read -23.0 dBFS within 1 dB on A, C and Z.
- A quiet baseline at -43 dBFS followed by an entry at -23 dBFS must be reported as about 20 dB above the baseline.
- The microphone banner is visible whenever the stream is live and hidden when it is not; the track is stopped on stop and on discard; leaving the screen while live is refused.
- What the app says when the browser reports gain control on, when it reports only echo cancellation (as Safari does), and when the input clips.
- A refused microphone, and the manual-entry route.
- No `MediaRecorder` is constructed until the clip button is pressed. A clip can be kept, played and deleted.
- A backup built in Node imports into real IndexedDB; HTML, CSV and backup downloads are complete; the backup re-imports into a second, empty browser profile with every entry identical.
- Damaged and foreign files are refused and change nothing.
- Print layout shows only the report.
- Offline: after one visit, the app loads and logs with the network gone.
- axe finds no WCAG 2.2 AA violations on any screen, in dark and light themes; touch targets are at least 44 px; the two-tap flow works from the keyboard.
- Every test fails on any console error, any Content Security Policy violation, or any request to another origin.

**One Chromium-only test** uses the real `getUserMedia` with Chromium's fake capture device playing a WAV file. It is the only test in which the constraints reach a browser and the browser's own `getSettings()` answer comes back. It still is not a microphone.

**The crowd map**, which is built and not switched on ([crowd-map-proposal.md](crowd-map-proposal.md)):

- The demo map screen runs in all three engines under the same rule as everything else: any request to another origin fails the test. It is also opened on the deployed site after each deploy.
- One Chromium project (`chromium-crowd`) runs the app built **with** a backend address, against a pretend backend inside the browser. It checks that nothing is requested before consent, that only the four documented requests exist, that the bytes sent are the bytes previewed and pass the backend's own parser, and that deletion and withdrawal work. The released app is not built this way.
- The backend's own tests (`cd backend && npm run check`) run the Worker in Cloudflare's local runtime with a local SQLite file: schema, 1,800 fuzzed requests, rate limits, deletion and expiry, publication thresholds, the estimator against the simulation's known truth, and ten attacks with their recorded outcomes.
- None of this has run on Cloudflare, on a phone, or with a real contributor.

**The deployed site** is checked by `npm run check:deployed` after each deploy: pages and assets load, the policy and manifest are as built, and the commit matches.

## Limits of the browser tests

- The other engines replace `getUserMedia` with a synthesised stream, because Firefox and WebKit have no fake device that plays a known file. So in those engines the constraints are checked as "asked for", not as "honoured".
- On the CI machines, which have no sound hardware, Firefox needs a null audio device (PulseAudio) before it will run an AudioContext. Chromium and WebKit do not.
- Playwright's WebKit is not iOS Safari. It has no audio session, no screen lock and no Home Screen mode.
- The keyboard test is skipped on WebKit, where tabbing to buttons depends on a system setting.
- Wake lock, backgrounding, incoming calls and storage eviction cannot be exercised in these tests.

## Not tested on a real phone

Before trusting it, on an iPhone (Safari and installed to the Home Screen) and an Android phone (Chrome, and ideally Firefox):

1. **What `getSettings()` reports.** Open Setup, run "Check the microphone", and read the table. On iOS I expect only echo cancellation to be reported.
2. **Whether gain control is really off.** Play a steady tone, then the same tone 10 dB louder from the same place. The entry should read about 10 dB higher. If it reads much less, something is compressing.
3. **Sample rate**, shown in an entry's raw figures. Try with and without Bluetooth headphones connected; a headset microphone at 16 kHz is a different instrument.
4. **Noise floor.** Record a baseline in the quietest room available and compare its level with a louder room's. If they are within a few decibels, the microphone's own noise dominates.
5. **Clipping.** Log something loud close up. The entry should be flagged.
6. **Bass.** Play 63 Hz and 125 Hz tones through a real speaker and see whether the bands show them.
7. **Locking the screen and switching apps mid-entry**, in the browser tab and in the installed app. The entry should be flagged as interrupted, and the banner should be truthful when the app returns.
8. **Wake lock.** Does the screen stay on during a ten-minute entry? On iOS below 18.4 in the installed app I expect not.
9. **An incoming call or alarm** during an entry.
10. **The iOS output side effect.** Start music in another app, then start an entry. Does the volume or the route change?
11. **Clip format and playback.** Keep a clip, export a backup, and open the clip on a computer. Check the file plays and is under the tribunal's 10 MB limit.
12. **Install flow** on both, and that the installed app opens offline.
13. **Storage.** Whether iOS evicts the data after weeks unused, and what the storage figure in Setup shows after a few clips.
14. **Printing and saving the report as PDF** from the phone.
15. **A screen reader pass** with VoiceOver and TalkBack: starting and stopping, and hearing the banner announced.
16. **One-handed use at night.** The point of the thing.
