# A shared noise map: design note

> **Superseded in part, 2026-12-24.** [crowd-map-proposal.md](crowd-map-proposal.md) answers the open questions below and describes what has since been built and left switched off. The record it proposes is coarser than the one in the table here, and carries no level. This note is kept because its cautions still stand, the last one above all: who should hold the data is a question the proposal hands back rather than answers.

**This is a design note, not a feature.** noise-log uploads nothing. There is no server, no account and, in the released app, no code path that sends a log anywhere. What exists today is a format and a preview of it, so the idea can be argued with before anything is built.

## Why think about it at all

One person's log helps that person. Many people's logs would show something no agency measures: where and when residents are disturbed, by what, across a city. A city has complaint counts and a handful of monitoring sites. It does not have this. The data could only come from people, which is also why it is hard to get right.

## What exists in v0.1

`src/core/contribution.ts` defines a **contribution record**, version 1: what one entry would be reduced to if its owner chose to share it. The Report screen links to a preview ("See what a record would contain") that shows the exact records and saves them to a file on the device.

| Field                     | Content                                                                                                     |
| ------------------------- | ----------------------------------------------------------------------------------------------------------- |
| `date`, `hour`, `weekday` | Local date and the hour the entry began. Minutes are dropped                                                |
| `area`                    | One of the City of Vancouver's 22 local areas, chosen by the user, or null. Never an address or coordinates |
| `category`                | Construction, music, voices and so on                                                                       |
| `duration`                | A bucket: under 1 min, 1 to 5, 5 to 15, 15 to 60, 1 to 4 h, over 4 h                                        |
| `measured`, `basis`       | Whether the microphone was used, and what the level is relative to                                          |
| `aboveDb`, `maxAboveDb`   | Average and maximum above the quiet baseline, whole dB                                                      |
| `cMinusA`                 | The bass indicator                                                                                          |
| `bands`                   | Octave bands relative to the 1 kHz band: a spectrum shape                                                   |
| `deviceClass`             | Browser family and platform, without versions                                                               |
| `processing`              | Whether the browser reported signal processing off, on, or did not say                                      |
| `clipped`                 | Whether the input reached full scale                                                                        |

Left out, and tested as left out (`test/unit/contribution.test.ts`): audio, notes and every free-text field, name, address, coordinates, minutes and seconds, exact duration, entry ids, device and microphone names, browser versions, absolute levels. Records are sorted by content so their order says nothing about the log.

I used named local areas instead of a grid because a grid cell needs coordinates to compute, and the app has never asked for location. A grid of a few hundred metres would be the better unit for a map; it would have to be computed on the device from a point the user picks, with only the cell id kept.

## What a map would need before it could be trusted

### 1. Levels from different phones are not comparable

A "+18 dB" on one phone and a "+18 dB" on another are both differences from each phone's own quiet baseline. The baselines differ: one bedroom is quieter than another, and one microphone's self-noise is higher than another's. A noisy microphone compresses every difference measured on it.

A normalisation worth trying, and its limits:

- Treat each device's records as a distribution and compare **ranks within a device**, not decibels across devices. "This was in the loudest tenth of what this phone has logged" survives an unknown gain and an unknown noise floor.
- Use the **spectrum shape** (bands relative to 1 kHz, and C minus A) to classify the kind of sound. Shape is independent of gain, though not of a phone's frequency response.
- Where a contributor has calibrated against a real meter, weight their absolute estimate more, and use contributors who are near each other in time and place to estimate offsets for the uncalibrated ones.

Limits: ranks need many records per device before they mean anything. Self-selection (below) shifts each device's distribution. Offsets estimated from neighbours assume they heard the same source at similar distance, which indoors is false. I would publish counts and durations first and treat any level layer as experimental until it had been checked against real monitoring data.

The honest first map is not a loudness map. It is a map of **when and how often people logged a disturbance, by kind**.

### 2. Bias

People who log are people who are bothered. Their number in an area reflects how many heard about the app, their housing, their hours and their temper as much as the noise. A cell with no records is not a quiet cell. Any display has to say so, show the number of contributors beside every figure, and never rank neighbourhoods.

### 3. Spam and manipulation

A map that can embarrass a venue or a builder will be attacked, and one that can raise a complaint count will be gamed. Minimum defences: one device may add only so many records a day; a cell's figure is the median across contributors, not a sum of records, so one person cannot move it; measured records carry more weight than typed ones; records are accepted only if the app version produced the fields consistently. None of this stops a determined person with several phones. Without accounts, nothing does, and with accounts the privacy story is worse. I do not have a good answer.

### 4. Not identifying anyone

Hour, area and category are enough to single a person out when few people contribute. Before a cell and time slice is shown at all it should have records from at least k distinct contributors; I would start at k = 5 and aggregate by week or by hour-of-week, not by date. The risk runs both ways: the contributor, and the neighbour the records point at. A category and an hour in a small cell can identify a source. That is an argument for coarse cells and against a "top addresses" view, ever.

### 5. Consent and deletion

Opt in, per export, after seeing the exact records: the preview screen exists for this. Sharing must not be a setting that stays on. To delete, a contributor needs a handle on their records; a random token kept only on the device, sent with each batch, lets them ask for deletion without an account. Lose the phone and the handle is gone, which should be said up front.

### 6. Who holds it

Not me, personally, on a hobby server. A dataset about where people live and when they are home at night needs an operator with a legal identity, a retention policy, and a reason to exist beyond one developer's interest: a university group, a tenants' organisation, a public health unit. In BC an organisation collecting this would be under PIPA. Until there is such a holder, the right amount of collection is none.

## What I would do next

1. Leave collection unbuilt.
2. Use the preview export by hand with a few willing people, and see whether the records are useful and whether anyone can be picked out of them.
3. Talk to someone who would hold the data before writing a line of server code.
