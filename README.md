# noise-log

[![CI](https://github.com/ACHultman/noise-log/actions/workflows/ci.yml/badge.svg)](https://github.com/ACHultman/noise-log/actions/workflows/ci.yml)

A phone web app for keeping an honest, timestamped record of a noise problem: construction at 6 a.m., a neighbour's subwoofer, a bar's patio. It is meant to be useful when you complain to a landlord, a strata council or the city.

**Open it: https://achultman.github.io/noise-log/**

It installs to the home screen and works offline. Everything stays on the phone. There is no account and nothing is uploaded.

<p>
  <img src="docs/screenshots/logging.png" width="260" alt="The logging screen: a banner saying the microphone is on and no audio is being kept, a timer, a large Stop button, and a level 25 dB above the room's quiet baseline.">
  <img src="docs/screenshots/entry.png" width="260" alt="A saved entry: start and end time with the UTC offset, length, how it was logged, and the level as a difference from the quiet baseline.">
</p>

The screenshots are from a desktop browser at phone size, with a synthesised signal standing in for the microphone. I have not yet run this on a real phone. See [what was tested](docs/testing.md).

## What it does

- **Two taps.** Start when the noise starts, Stop when it ends. It records the start and end from the phone's clock with the time zone, the duration, and the level. Afterwards you can add what it was, where you were, whether windows were open, and a note. You can also type in an entry from memory; it is marked as such.
- **A report.** Pick a period and get a plain document: how the log was made and its limits first, then totals, a chart by hour of day, counts inside night hours and outside construction hours, and every entry. Print it, save it as PDF, or download HTML or CSV. It ends with a declaration to sign.
- **A backup.** One ZIP with the log as JSON and CSV and any clips. It imports on another phone. The app reminds you, because a log that lives in one browser is one cleared cache from gone.
- **The rules.** Vancouver's noise by-law and BC's strata and tenancy rules, each quoted with its section, link and the day I read it.

## How it measures

The microphone signal goes through an AudioWorklet that computes A-weighted, C-weighted and unweighted equivalent levels, the fast maximum, L10 and L90, and octave bands from 31.5 Hz to 8 kHz so that bass shows up. The filters follow IEC 61672-1 and are built for whatever sample rate the phone gives. Against the standard's curve they are within 0.08 dB up to 10 kHz at 48 kHz and within 0.5 dB to 20 kHz at every rate I test.

The app asks the browser to turn off automatic gain control, noise suppression and echo cancellation. Then it checks what the browser says it applied and shows you. Safari only reports one of the three, and the app says that too.

Levels are shown relative to a **quiet baseline**: 30 seconds you record when the room is quiet. An entry reads "about 18 dB above the room's quiet baseline", not "63 dB". If you own a real sound level meter you can calibrate against it once, and then you get an estimate in dB(A) with a stated allowance.

Details and test figures: [docs/measurement.md](docs/measurement.md).

## What a phone cannot tell you

- **Decibels of sound pressure.** The microphone is not calibrated and the phone and browser may alter the signal. Studies of native meter apps found errors of several decibels between phones, more on Android. Nobody has validated a meter in a browser.
- **Whether a by-law limit was exceeded.** Vancouver's by-law defines its limits as readings on a calibrated Type 2 meter at a defined place. A BC tribunal has given no weight to readings from an uncalibrated decibel app.
- **Much about deep bass.** Phones are built for speech. Treat the two lowest bands as indications.
- **Very quiet rooms.** Near 30 dB(A) the microphone's own hiss is what gets measured.

What a log can show is when, how long and how often, which is what the tribunal decisions I read turn on. The research is in [docs/phones-and-browsers.md](docs/phones-and-browsers.md).

## Rules covered

This is information, not legal advice.

| Place             | Rules                                                                                                                                               | Source                                                                                                                                                                                                                                                                      |
| ----------------- | --------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| City of Vancouver | Night hours, construction hours, the "clearly audible" rule, level limits, bass limits for commercial premises, what counts as a measurement, fines | [Noise Control By-law No. 6555](https://bylaws.vancouver.ca/6555c.PDF), consolidated to December 15, 2026                                                                                                                                                                   |
| City of Vancouver | Barking                                                                                                                                             | [Animal Control By-law No. 9150](https://bylaws.vancouver.ca/9150c.PDF), s. 4.12                                                                                                                                                                                            |
| City of Vancouver | Reporting: Van311, 3-1-1, after hours                                                                                                               | [van311.ca](https://van311.ca/services/noise), [vancouver.ca](https://vancouver.ca/home-property-development/manage-noise.aspx)                                                                                                                                             |
| British Columbia  | Strata: standard bylaw 3, complaints, fines, the Civil Resolution Tribunal                                                                          | [Strata Property Act](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/98043_18), [Regulation](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/43_2000), [CRT Act](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/12025_01) |
| British Columbia  | Tenancy: quiet enjoyment, what to keep                                                                                                              | [Residential Tenancy Act s. 28](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/02078_01), [RTB Policy Guideline 6](https://www2.gov.bc.ca/assets/gov/housing-and-tenancy/residential-tenancies/policy-guidelines/gl06.pdf)                                 |

All read on 2026-12-24. Every rule is one record in [src/core/rules](src/core/rules) with a verbatim quote, and tests fail if one lacks a source or if the hours the app counts with differ from the quoted text. The City's site blocks automated requests, so the by-law was read in a browser and the quotes taken from an archived copy; what that leaves unverified is listed in the app and in [docs/rules.md](docs/rules.md). Another city is another file of the same shape.

## Privacy, and recording other people

By default no audio is kept. The level is computed and the sound is discarded.

You can choose to keep one clip per entry, 30 seconds at most. It stays on the phone, can be deleted, and is listed in the report by file name and checksum, not embedded. A clip may capture voices. In Canada it is an offence to intercept a private communication you are not party to, and BC has a privacy tort that names eavesdropping. Whether speech heard through a wall counts is not settled. I wrote up what I read and what is uncertain in [docs/recording-law.md](docs/recording-law.md).

A banner is on screen whenever the microphone is live, and you cannot leave the screen while it is. The app does not record in the background, on a timer, or with the screen off, and will not be made to.

The page makes no third-party requests. A Content Security Policy forbids them, and the tests fail if one happens.

## The MCP server

A small read-only [MCP](https://modelcontextprotocol.io) server reads a backup you exported and answers questions about it: "how many incidents after 10 p.m. in March", "draft a letter to my strata from the log". It shares the app's code, so its counts are the report's counts.

```sh
npx -y --allow-git=root github:ACHultman/noise-log#v0.1.0 --file ~/Downloads/noise-log-backup-2026-12-24.zip
```

Four tools, all read-only: `summarize_log`, `list_incidents`, `complaint_facts`, `get_rules`. One prompt: `draft-complaint-letter`. It reads the one file and makes no network requests. It scores 100 on [mcp-pedant](https://github.com/ACHultman/mcp-pedant).

One thing to know: the server sends nothing anywhere, but the assistant you connect it to sees what the tools return, notes included. If that assistant runs in the cloud, that part of your log goes there.

To try it without a phone, point it at [examples/sample-log.json](examples/sample-log.json), which is invented.

## Crowd map: built, not switched on

An opt-in shared map of what people log, by neighbourhood, has been designed and built in this repository. **It is not running. Nothing is collected, from anyone, and no data exists.** The released app is built without a backend address, so it contains no code that could send an entry, and "nothing leaves your device" is as true as it was.

What is in the repository:

- **[docs/crowd-map-proposal.md](docs/crowd-map-proposal.md)**: the design, with reasons and rejected alternatives. What would be collected and how identifiable it is, the consent screen word for word, what abuse can and cannot be stopped without accounts, what the statistics can honestly say, the law, hosting, a pilot plan, and the decisions that have to be made before anything is switched on. With it: a [draft privacy policy](docs/crowd-map-privacy-policy.md), a [draft retention schedule](docs/crowd-map-retention.md) and the [simulation results](docs/crowd-map-simulation.md).
- **The map screen** (Report, then "A demo of a shared map"). In the released app it shows invented figures under the heading "Demo data. Collection is not switched on." It makes no request.
- **A backend** in [backend/](backend/): a Cloudflare Worker and a D1 schema, with tests that run it on your machine and an attack suite that records what it stops and what it does not. It has never been deployed and no hosted project exists for it.
- **The sharing screens** (consent, choose entries, see the exact bytes, send, delete). They are compiled into the app only when it is built with a backend address, which no build in this repository's CI does. [test/unit/crowd-build.test.ts](test/unit/crowd-build.test.ts) builds the app both ways and checks.
- **A simulation** in [sim/](sim/) of invented households, used to decide what to publish and how to word it.

The record that would be shared is much coarser than the preview on the Report screen: a month, weekday or weekend, a part of the day, a kind, one of three lengths, and whether it was measured. No level, no date, no hour.

[docs/crowd-map.md](docs/crowd-map.md) is the earlier design note that the proposal answers.

## Prior art

The Noise App in the UK uploads clips to councils that subscribe. NIOSH SLM and Decibel X are meters. Councils hand out paper diary sheets. I did not find a Canadian tool that keeps the diary, measures honestly, and keeps the data on the phone. More in [docs/prior-art.md](docs/prior-art.md).

## Development

```sh
npm ci
npm run dev          # the app, on localhost
npm run check        # lint, types, unit tests, build
npm run e2e          # Playwright in Chromium, Firefox and WebKit
npm run dsp-report   # filter error against the standard curve
npm run pedant       # audit the MCP server

cd backend && npm ci && npm run check   # the crowd map's backend, locally; nothing is deployed
node sim/run.ts      # the crowd map simulation; rewrites docs/crowd-map-simulation.md
```

Node 22 or later. TypeScript, Vite, no framework. The runtime dependencies are the MCP SDK and zod, used only by the server; the web app has none.

## Licence

MIT. See [LICENSE](LICENSE). Security reports: [SECURITY.md](SECURITY.md).
