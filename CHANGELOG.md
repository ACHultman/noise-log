# Changelog

This project follows [Semantic Versioning](https://semver.org). Dates are YYYY-MM-DD.

## Unreleased

### Crowd map: built, not switched on

Nothing here changes what the released app does, except for one new screen that shows invented figures. No backend is hosted and nothing is collected.

- A proposal for an opt-in shared map, with a draft privacy policy and retention schedule: `docs/crowd-map-proposal.md`.
- A map screen, `#/map`: a list of the 22 local areas with a secondary map. In the released build it shows bundled synthetic figures under "Demo data. Collection is not switched on." and makes no request.
- A crowd record format, far coarser than the contribution record, with no level, date or hour: `src/core/crowd/`.
- A backend (Cloudflare Worker and D1 schema) in `backend/`, tested locally, never deployed, with an attack suite and its recorded results.
- Consent, sharing and deletion screens that exist only in a build made with `NOISE_LOG_CROWD_ORIGIN`, which no workflow sets. A test builds the app both ways and checks the released one has no such code and an unchanged Content Security Policy.
- A simulation of invented households in `sim/`, and its results in `docs/crowd-map-simulation.md`.
- City of Vancouver local area boundaries and 2016 census counts in `data/vancouver/`, under the Open Government Licence – Vancouver.

## 0.1.0 - 2026-12-24

First release.

### The app

- Two-tap logging with start and end time, UTC offset and zone, duration, and a clock check against the site's own server when online.
- Level measurement in an AudioWorklet: LAeq, LCeq, LZeq, LAFmax, L10, L50, L90, octave bands 31.5 Hz to 8 kHz, peak and clipping.
- Requests gain control, noise suppression and echo cancellation off, and shows what the browser reports it applied.
- Levels shown relative to a recorded quiet baseline. Absolute estimates only after a one-point calibration, with a stated allowance.
- Optional audio clip, one per entry, 30 seconds at most, kept on the device with its SHA-256.
- Entries from memory, marked as such.
- Report for a period: method and limits, totals, hour-of-day chart, night-hours and construction-hours counts, entries, clips listed, rules cited, declaration. Print or PDF, HTML, CSV.
- Backup and restore as one ZIP, with checksums verified on import. Backup reminders. Storage quota handling.
- Rules for the City of Vancouver and British Columbia as data, each with a quote and source.
- A preview of a coarse "contribution record" format. Nothing is collected.
- Installable, offline, strict Content Security Policy, no third-party requests.

### The MCP server

- `noise-log-mcp`: read-only stdio server over an exported log. Tools `summarize_log`, `list_incidents`, `complaint_facts`, `get_rules`; prompt `draft-complaint-letter`.

### Known limits

- Not yet run on a real phone. See docs/testing.md for what to try.
- Rules cover Vancouver and BC only.
