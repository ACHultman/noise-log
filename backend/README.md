# The crowd map's backend

**Not deployed. No Cloudflare account, database, key or hostname exists for it, and nothing in this repository creates one.** Read [docs/crowd-map-proposal.md](../docs/crowd-map-proposal.md) first: switching this on is a decision for the project's owner, and section 9 there lists the steps.

A Cloudflare Worker in front of a D1 (SQLite) database. Four routes:

| Route                    | What it does                                                                                                                      |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `POST /v1/contributions` | Accepts a submission in the exact shape of [`src/core/crowd/record.ts`](../src/core/crowd/record.ts), or refuses it with one word |
| `POST /v1/delete`        | Deletes records by the contributor's monthly code. Works even when collection is off                                              |
| `GET /v1/cells`          | The published totals: closed months only, areas with at least 20 contributors                                                     |
| `GET /v1/status`         | Whether collection is on, for which areas, for which months                                                                       |

There is no route that returns a stored record, a hash or a counter. The Worker is the only way to the database; there is no public database key.

## Running it on your machine

```sh
cd backend
npm ci
npm run check     # types, then every test below
npm run dev       # wrangler dev --local on http://localhost:47615, refusing everything, as configured
```

Nothing here contacts Cloudflare. `wrangler dev --local` and the tests run Cloudflare's open-source runtime (`workerd`) with a SQLite file in a temporary directory.

## Tests

| File                     | What it shows                                                                                                                           |
| ------------------------ | --------------------------------------------------------------------------------------------------------------------------------------- |
| `test/schema.test.ts`    | The database refuses bad rows on its own, whatever the Worker does: wrong values, a second area for one code, a 61st record, any update |
| `test/ingest.test.ts`    | Only the documented shape gets in. 1,500 damaged requests and 300 valid ones                                                            |
| `test/limits.test.ts`    | Each rate limit, and that the counts it keeps are deleted on schedule                                                                   |
| `test/deletion.test.ts`  | Delete one, delete all, guessed codes delete nothing, records expire at 90 days                                                         |
| `test/public.test.ts`    | What is published and when; thresholds; nothing about an open month                                                                     |
| `test/aggregate.test.ts` | The published figures against the simulation's known truth                                                                              |
| `test/attack.test.ts`    | Ten abuse cases. Writes [`attack-results.json`](attack-results.json), including the ones that succeed                                   |
| `test/privacy.test.ts`   | The address, the code and the record ids are nowhere in the database; the source reads only four headers and logs nothing               |
| `test/worker.test.ts`    | The bundled Worker in `workerd`, and `wrangler dev --local` as configured refusing a contribution                                       |

## Configuration

`wrangler.jsonc` ships with collection off (`ACCEPTING` is `"false"`), no area open (`PILOT_AREAS` is empty), request logs and traces off, and a database id of all zeros so that a deploy fails. The limits are in `src/app.ts` (`POLICY`) and `src/core/crowd/record.ts` (`LIMITS`).

## What the local runtime does not tell you

- The free plan's 10 ms CPU limit is not enforced locally. The daily job has not been measured against it.
- `CF-Connecting-IP` is set by the tests. On Cloudflare it is set by the edge.
- D1 under concurrent writes may behave differently from one local SQLite file.
