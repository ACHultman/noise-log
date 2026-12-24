# Shared map: data retention schedule (DRAFT, not in force)

**This is a draft.** Nothing is being collected and no backend exists. It describes what the code in [backend/](../backend/) does when run, so that it can be reviewed with the [proposal](crowd-map-proposal.md) and the [draft privacy policy](crowd-map-privacy-policy.md). Each line names what enforces it.

A "day" and a "month" are Vancouver time.

## On the server

| What                                                                                                                                                                      | Where                                    | Kept until                                                                                                                                            | What deletes it                     | Checked by                                                                                                             |
| ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ---------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------- | ----------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| A shared record: area, month, weekday or weekend, part of day, kind, length, measured or not, with a hash of the contributor's monthly code and a hash of the record's id | Table `contributions`                    | 90 days after the last day of its month. For March, through 29 June                                                                                   | The daily job, at 10:17 UTC         | `backend/test/deletion.test.ts`                                                                                        |
| The same, when its contributor deletes it or withdraws                                                                                                                    |                                          | Immediately                                                                                                                                           | The contributor, from their device  | `backend/test/deletion.test.ts`                                                                                        |
| Requests and new contributors per network per day, under a keyed hash of the network part of the IP address                                                               | Table `counters`                         | The end of the next day                                                                                                                               | The daily job                       | `backend/test/limits.test.ts`                                                                                          |
| Records per contributor code per day                                                                                                                                      | Table `counters`                         | The end of the next day; at once if the contributor withdraws                                                                                         | The daily job; the deletion request | `backend/test/limits.test.ts`                                                                                          |
| New contributors per network in the calendar month, under a keyed hash with a monthly key                                                                                 | Table `counters`                         | The 2nd of the next month                                                                                                                             | The daily job                       | `backend/test/limits.test.ts`                                                                                          |
| The random keys for those hashes                                                                                                                                          | Table `salts`                            | With the counts they belong to                                                                                                                        | The daily job                       | `backend/test/limits.test.ts`                                                                                          |
| Published totals for an area and month                                                                                                                                    | Table `published`                        | Indefinitely. Recalculated daily while the month's records exist; removed if the area falls below 20 contributors; final once the records are deleted | The daily job                       | `backend/test/public.test.ts`                                                                                          |
| IP addresses, user-agents, request times                                                                                                                                  | Not stored by the backend                |                                                                                                                                                       |                                     | `backend/test/privacy.test.ts`                                                                                         |
| Request logs                                                                                                                                                              | Switched off in `backend/wrangler.jsonc` |                                                                                                                                                       |                                     | `test/unit/crowd-build.test.ts` reads the configuration; **the live setting has to be checked by hand after a deploy** |

## Held by the host, outside the operator's control

| What                                                                           | Who        | How long                                                                                                                                                                                                                               |
| ------------------------------------------------------------------------------ | ---------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Network data about each request, including the IP address                      | Cloudflare | Not stated in Cloudflare's privacy policy (read 2026-12-24)                                                                                                                                                                            |
| A point-in-time history of the whole database ("Time Travel" in D1), always on | Cloudflare | 7 days on the free plan, 30 on the paid plan ([documentation](https://developers.cloudflare.com/d1/reference/time-travel/), read 2026-12-24). Everything in the table above persists in that history for that long after it is deleted |

## On the contributor's device

| What                                           | Kept until                                                               |
| ---------------------------------------------- | ------------------------------------------------------------------------ |
| The secret that monthly codes are derived from | The person withdraws, uses "Delete everything", or clears the app's data |
| The list of what was sent                      | The same                                                                 |

Neither is in a backup file.

## If the pilot ends

Collection is switched off. The database is deleted, which removes every table above. The published totals are kept as a file in the repository with a note of the date.

## Review

This schedule should be re-read whenever the record format, the limits or the host changes, and at least once a year while anything is being collected.
