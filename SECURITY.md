# Security

## Reporting a vulnerability

Use GitHub's private vulnerability reporting: [Report a vulnerability](https://github.com/ACHultman/noise-log/security/advisories/new). Please do not open a public issue for something exploitable.

Fixes land on `main`, are deployed to the site, and go into a new tagged release. Only the latest release is supported.

## What this is

**The web app** is a static site. It has no server of its own, no account and no analytics. It stores the log in the browser's IndexedDB on your device. A Content Security Policy allows scripts, styles and connections from its own origin only. Its one network request after loading is a `HEAD` to its own `build.json`, to compare the phone's clock with the server's.

**The crowd map** is built and not switched on. The released app is compiled without a backend address: the code that could send a record is not in it, and its Content Security Policy is unchanged. `backend/` holds a Cloudflare Worker that has never been deployed. If it is ever switched on, the policy gains exactly one origin in `connect-src`, and this file has to change in the same commit. See [docs/crowd-map-proposal.md](docs/crowd-map-proposal.md).

**The MCP server** is a local process that speaks MCP on stdin and stdout and reads one file you name. It opens no sockets, makes no network calls, runs no subprocesses and writes nothing.

## What it defends against

- **Hostile files on import.** A backup is validated field by field before anything is stored; unknown fields are dropped; ZIP entry names that try to climb out of the archive are refused; each clip must match its recorded SHA-256. A file that fails changes nothing.
- **Markup in notes.** Everything a person typed is escaped in the report and inserted as text in the app. The policy would block an injected script even if that failed.
- **Spreadsheet formulas.** CSV cells that begin with `=`, `+`, `-` or `@` are prefixed so a spreadsheet shows them as text.
- **Silent recording.** The microphone is opened only by a tap, a banner is shown while it is live, navigation is refused while it is live, and the tests check the track is stopped afterwards. No audio is kept without a second explicit tap.
- **Malformed MCP input.** Tool arguments are validated against strict schemas; an unknown parameter is refused.

## What it does not defend against

- **Someone with your unlocked phone.** The log is not encrypted at rest beyond what the phone does.
- **The browser clearing storage.** Browsers may evict a site's data. Make backups; the app reminds you.
- **A backup file once exported.** It is an ordinary ZIP with your notes, your address if you entered one, and any clips. Treat it accordingly.
- **The assistant you connect the MCP server to.** The server sends nothing, but the client receives what the tools return, including your notes. Notes are free text; a note is data, and a model may still read it as instruction.
- **The hosting.** The site is served by GitHub Pages. Whoever controls this repository controls the code your browser runs. To pin a version, download the site zip from a release and host it yourself.
- **The install path for the MCP server.** `npx github:ACHultman/noise-log` clones this repository, installs its dependencies and runs the TypeScript compiler on your machine. Pin a release tag.
