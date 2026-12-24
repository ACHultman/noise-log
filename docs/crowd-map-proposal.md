# Crowd map: a proposal, and what was built to test it

**Status on 2026-12-24: built, not switched on.** No backend is hosted anywhere. No account, database, key or hostname exists for one. The released app is built without a backend address, contains no code that could send an entry, and still says "nothing leaves the device", which is still true. Its new map screen shows invented figures under the heading "Demo data. Collection is not switched on."

This document is addressed to Adam Hultman, who owns the project and is the only person who can decide whether any of this goes further. It was written by Claude (an AI model), working as an agent in his repository, and it is a proposal for him to accept, change or reject. It is not legal advice. Section 5 lists what a lawyer has to confirm before anything is collected.

It replaces the open questions in [crowd-map.md](crowd-map.md), the earlier design note. One of that note's conclusions is not answered here and cannot be answered by code: it said the holder of this data should not be one person on a hobby server. This proposal describes a pilot small enough that the risk is modest if you are that person, and it lists the question as the first decision in section 10.

Contents: [1. What is collected](#1-what-is-collected) · [2. Consent](#2-consent) · [3. Abuse](#3-abuse-and-integrity-without-accounts) · [4. Statistics](#4-the-statistics) · [5. Law](#5-law) · [6. Hosting](#6-hosting) · [7. Open data](#7-open-data) · [8. Pilot](#8-a-pilot) · [9. Switching it on](#9-switching-it-on) · [10. Decisions](#10-decisions-only-you-can-make) · [11. Not verified](#11-what-has-not-been-verified)

## The proposal in one page

- **Collect less than the earlier design note planned.** Each shared record says: month, weekday or weekend, part of the day, kind of noise, one of three lengths, measured or typed. With it go a local area chosen by the person and a random code. No level, no date, no hour, nothing about the phone.
- **Publish only area totals**, monthly, a week after the month ends, for areas with at least 20 contributors, with no figure that fewer than 5 contributors stand behind.
- **No decibels on the map.** The simulation shows a between-area loudness figure cannot be supported from uncalibrated phones by any method tried, and no real phone has ever been tested with this app.
- **Say what the figures are**: shares of the reports that people chose to share. Not the noise in a neighbourhood, not complaint counts, not a ranking.
- **Consent each time**, on a screen that shows the exact bytes, with nothing ticked by default and no request of any kind before the person agrees.
- **Deletion without accounts**, by a secret kept on the device. Records are deleted after 90 days whatever happens.
- **Host on Cloudflare Workers with a D1 database**, at no cost at pilot scale. The price of that choice is that the data sits in the United States; no free option keeps it in Canada.
- **Pilot in one or two large areas**, and stop if 20 contributors cannot be reached honestly in three months.
- **Unsolved, and said plainly:** a person with a few hundred internet addresses can invent an area's worth of contributors, and nothing short of accounts stops a small coordinated group. The stored rows are not anonymous to someone who holds the database and already knows what a particular person logged.

## 1. What is collected

### The record

The app already had a "contribution record" ([contribution.ts](../src/core/contribution.ts)): what one entry is reduced to before it could be shared. The crowd record is a further reduction of it, defined once in [src/core/crowd/record.ts](../src/core/crowd/record.ts) and used by the app, the backend and the tests alike.

One request carries:

```json
{
  "format": "noise-log-crowd-submission",
  "version": 1,
  "month": "2026-03",
  "area": "Mount Pleasant",
  "pseudonym": "(43 characters, random-looking)",
  "records": [
    {
      "rid": "(22 characters, random)",
      "dayType": "weekday",
      "dayPart": "night",
      "category": "music",
      "length": "over-1-h",
      "measured": true
    }
  ]
}
```

| Field       | Values                                                                                 | Why it is this coarse                                                                      |
| ----------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------ |
| `month`     | A calendar month, Vancouver time                                                       | A date plus an hour in a small area points at an event, and so at the person who logged it |
| `area`      | One of the City's 22 local areas, picked by the person                                 | The app has never asked for location. The smallest area has about 2,900 households         |
| `dayType`   | weekday, weekend                                                                       | Seven weekdays multiply the number of cells by 3.5 for little gain                         |
| `dayPart`   | night (10 pm to 7 am), morning, afternoon, evening                                     | Night is the question people ask. The exact hour is not needed to answer it                |
| `category`  | The app's nine kinds                                                                   | Already coarse                                                                             |
| `length`    | under 5 min, 5 to 60 min, over 1 h                                                     | Three buckets instead of the contribution record's six                                     |
| `measured`  | true, false                                                                            | Lets a reader see how much was typed from memory                                           |
| `pseudonym` | A code derived on the device from a secret that never leaves it, different every month | Lets the backend count contributors instead of records, and lets the person delete         |
| `rid`       | A random id per record                                                                 | Makes a retry harmless and lets one record be deleted                                      |

There are 2 × 4 × 9 × 3 × 2 = 432 possible records for an area and month.

### What is never collected

Audio. Notes, source descriptions and every other typed field. Name, address, coordinates. The date, the weekday, the hour, the exact duration. **Every level in any form**: no decibels, no "above baseline", no octave bands, no bass indicator. The browser, the platform, what the browser reported about signal processing, whether the input clipped. Entry ids. Anything about other entries in the log. The secret the pseudonym is derived from.

The backend refuses a request with any field it does not know, so a later version of the app cannot start sending more without the backend being changed too. The ingestion tests feed it 1,500 damaged requests to check ([backend/test/ingest.test.ts](../backend/test/ingest.test.ts)).

### What was considered and rejected

- **Sending the existing contribution record as it is** (date, hour, relative level, bands, device class). Rejected. Date and hour in an area of a few thousand households is close to a description of one event. Device class and band shape together would act as a fingerprint that links a person's records across months. And the level cannot be used anyway (section 4).
- **A grid of a few hundred metres** instead of named areas. Rejected for now: it needs a location, the app has never asked for one, and a cell of that size holds a few hundred households, where 20 contributors would be a tenth of everyone.
- **A stable device id.** Rejected. The pseudonym changes every month, so a person's months cannot be joined by anyone who lacks the device.
- **Adding random noise to the published figures (differential privacy).** Rejected for a pilot. With 20 to 50 contributors, noise large enough to give a real guarantee would be larger than the differences being shown, and the figures are republished daily while records are held, which spends a privacy budget that somebody would have to account for. Thresholds, ranges and rounding are cruder, and understandable.
- **Collecting any level.** Rejected for the first pilot; see section 4.

### How identifiable is it?

Three different audiences see three different things.

**1. The public sees only totals.** For an area and month with at least 20 contributors: the number of contributors as a range (20-49, 50-99, ...), the typical number of reports per contributor per week rounded to a half, and the share of reports by part of day, weekday or weekend, kind, length and how it was logged, each rounded to 5 points. A share is withheld if fewer than 5 contributors have a record in it, and when exactly one would be withheld a second is withheld too, so it cannot be worked out by subtraction. "None" and "fewer than 5" look the same. There are no cross-tabulations: nothing like "night and music". A month is published seven days after it ends and nothing about an open month is served at all, so nobody can watch a record arrive.

What 20 contributors means in each area, using the 2016 census ([data/vancouver](../data/vancouver/README.md)):

| Local area               | People, 2016 | Households, 2016 | 20 contributors is one household in | 5 is one in |
| ------------------------ | ------------ | ---------------- | ----------------------------------- | ----------- |
| Shaughnessy              | 8,430        | 2,935            | 1 in 147                            | 1 in 587    |
| South Cambie             | 7,970        | 3,130            | 1 in 156                            | 1 in 626    |
| Oakridge                 | 13,030       | 4,975            | 1 in 249                            | 1 in 995    |
| West Point Grey          | 13,065       | 5,380            | 1 in 269                            | 1 in 1,076  |
| Kerrisdale               | 13,975       | 5,530            | 1 in 276                            | 1 in 1,106  |
| Strathcona               | 12,585       | 5,855            | 1 in 293                            | 1 in 1,171  |
| Arbutus Ridge            | 15,295       | 6,065            | 1 in 303                            | 1 in 1,213  |
| Dunbar-Southlands        | 21,425       | 7,565            | 1 in 378                            | 1 in 1,513  |
| Riley Park               | 22,555       | 8,835            | 1 in 442                            | 1 in 1,767  |
| Victoria-Fraserview      | 31,065       | 10,150           | 1 in 508                            | 1 in 2,030  |
| Killarney                | 29,325       | 10,660           | 1 in 533                            | 1 in 2,132  |
| Marpole                  | 24,460       | 10,875           | 1 in 544                            | 1 in 2,175  |
| Sunset                   | 36,500       | 11,705           | 1 in 585                            | 1 in 2,341  |
| Hastings-Sunrise         | 34,575       | 12,785           | 1 in 639                            | 1 in 2,557  |
| Grandview-Woodland       | 29,175       | 14,975           | 1 in 749                            | 1 in 2,995  |
| Kensington-Cedar Cottage | 49,325       | 17,870           | 1 in 894                            | 1 in 3,574  |
| Mount Pleasant           | 32,955       | 17,990           | 1 in 900                            | 1 in 3,598  |
| Renfrew-Collingwood      | 51,530       | 18,875           | 1 in 944                            | 1 in 3,775  |
| Fairview                 | 33,620       | 19,540           | 1 in 977                            | 1 in 3,908  |
| Kitsilano                | 43,045       | 22,870           | 1 in 1,144                          | 1 in 4,574  |
| West End                 | 47,200       | 30,870           | 1 in 1,544                          | 1 in 6,174  |
| Downtown                 | 62,030       | 35,050           | 1 in 1,752                          | 1 in 7,010  |

Read the table this way: a published figure for Shaughnessy says something about a group of at least 20 households among roughly 2,900. Somebody who knows a neighbour uses the app learns that the neighbour is probably one of those 20 or more, and nothing about what the neighbour logged beyond what the whole group's shares say. In the smallest areas that is a thinner cover than in the large ones, which is one reason the pilot in section 8 starts with large areas.

Two residual risks in the published figures:

- **A group can be described even when no member is.** If 20 contributors in one area all log music at night, the map says so, and the people being complained about in a small area may be few. This is the "neighbour the records point at" from the earlier note. The area is the only location, there is no free text and no cross-tabulation, so the map cannot name a street or a venue. It can still say "night music, Strathcona". That is the purpose of the thing and also its sharpest edge.
- **Watching a deletion.** While records are held, a month's totals are recalculated daily so that a deletion takes effect. Someone who downloads the totals every day could see a share move by 5 points, or an area drop below 20 and disappear, and conclude that somebody withdrew records that leaned a certain way. That does not say who. The alternative, freezing totals at publication, would make deletion ineffective for 90 days, which is worse.

**2. Whoever can read the database sees rows.** That is you, Cloudflare as the host, and anyone who breaks in. A row has no name, address, date or time of arrival. But one contributor's rows for a month share a scrambled code, so they can be read together, and a month of someone's rows is distinctive. The simulation measured this ([section 6 of the results](crowd-map-simulation.md#6-what-the-stored-rows-would-give-away)):

| Contributors in the area and month | Whose month of rows is unlike any other | Knowing one record a person sent: fits only them | Knowing two different records: fits only them |
| ---------------------------------- | --------------------------------------- | ------------------------------------------------ | --------------------------------------------- |
| 20                                 | 100%                                    | 41%                                              | 85%                                           |
| 50                                 | 99%                                     | 24%                                              | 80%                                           |
| 200                                | 97%                                     | 7%                                               | 61%                                           |
| 1000                               | 91%                                     | 1%                                               | 30%                                           |

So the stored rows are **not anonymous** against someone who holds the table and already knows a couple of things a particular person logged. A landlord who received a complaint letter listing two incidents is such a person, if they also had the table. What they would gain is the rest of that person's rows for that one month: parts of the day, kinds and rough lengths. Nothing joins one month to another, and nothing in a row says where in the area. This is a small harm with a real probability only if the table leaks, and it is the reason for three rules: the table is never published or shared, rows are deleted 90 days after their month ends, and this document and the privacy policy treat the rows as personal information.

**3. The network sees an IP address.** See the next section.

### What the server sees anyway

Sending anything over the internet shows the receiver an IP address and a user-agent, and the time. Stated as it is:

- **The backend's own code** reads four request headers: content type, content length, origin, and the connecting IP address. It reads nothing else, never touches Cloudflare's `request.cf` object (which carries city, coordinates and network owner), sets no cookie, and writes no log line. A test reads the source to check ([backend/test/privacy.test.ts](../backend/test/privacy.test.ts)).
- **What it keeps of the address.** Only the network part (the first three numbers of an IPv4 address, the first 48 bits of an IPv6 one), run through a keyed hash with a random key that is replaced every day and deleted within two. Beside it: a count of that day's requests and of new contributors. One further count, new contributors from that network in the calendar month, is kept until the month ends, under a key deleted on the 2nd of the next month. None of this is stored with the records, and records carry no arrival time, so the table of counts cannot be joined to the table of records by anything stored.
- **How strong that is.** Weak against the operator. There are only 16.7 million IPv4 networks of that size, so anyone holding the database during those days, key included, can try them all in seconds and recover which networks sent something. The hashing keeps addresses out of casual view and out of a leaked copy that is more than two days old (a month, for the monthly count). It is not a guarantee against you or the host.
- **Timing.** For up to two days the counters also show how many records each pseudonym sent on each day. Someone with database access on the day could pair "this network was active today" with "this pseudonym was active today" when few people contribute. After two days that is gone.
- **The platform.** Cloudflare terminates the connection and runs the code, so it sees every request in full. Its own logging feature for Workers is switched off in the configuration that ships ([backend/wrangler.jsonc](../backend/wrangler.jsonc)); Cloudflare turns it on by default for new Workers and its logs can hold the client address. Beyond that feature, Cloudflare keeps network data about traffic for its own purposes under its privacy policy. Its Self-Serve Subscription Agreement says it "may monitor and inspect the traffic on the Cloudflare network, including any related logs, as necessary to perform the Services or protect the security or integrity of Cloudflare's network." The current privacy policy gives no number of days for this. That cannot be switched off by a customer, and the consent screen says so.
- **The host's restore history.** D1 keeps a point-in-time history of the whole database ("Time Travel") that is always on: 7 days on the free plan, 30 on the paid one ([Cloudflare's documentation](https://developers.cloudflare.com/d1/reference/time-travel/), read 2026-12-24). Every "deleted" and every "kept for two days" in this document therefore means gone from the live database then, and gone from the host's history up to 7 days later. The consent screen says so. Moving to the paid plan would make it 30 days and the consent text would have to change first.

## 2. Consent

### The screen

A person reaches it from Report, by choosing "Share entries to the neighbourhood map". Opening it makes no request. The backend first hears from a device after the person has ticked the age box and pressed the button. The text below is the text in the app ([src/app/crowd/consent.ts](../src/app/crowd/consent.ts)), and a test fails if this document and the app differ.

> **Add entries to the shared map**
>
> Nothing has been sent, and opening this screen sent nothing.
>
> **It is optional**
>
> The app works the same if you never do this. Nothing has been sent so far.
>
> **What is sent**
>
> For each entry you choose: the month, whether it was a weekday or a weekend, the part of the day (night, morning, afternoon or evening), the kind of noise, one of three lengths, and whether it was measured or typed from memory. With them go the local area you pick and a random code made on this device.
>
> **What is never sent**
>
> No audio. No notes or anything else you typed. No name, address or location. No date, hour or exact length. No level in decibels. Nothing about your phone.
>
> **You choose each time**
>
> Nothing is sent until you tick entries and press Send, and you see the exact records first. There is no setting that sends on its own.
>
> **What the server sees anyway**
>
> Sending anything over the internet shows the receiving server your IP address. The server uses it only to limit abuse. It keeps a scrambled form of the network part of the address, with a count of requests, for up to two days, and a count of new contributors from that network until the month ends. It does not store your address with your records. It does not store the time a record arrived, only how many your code sent that day, and that count is deleted within two days. The hosting company, Cloudflare, is in the United States. It carries the connection and keeps its own records of it under its own policy. It can also restore the database to how it was up to 7 days earlier, so anything deleted remains in that history for up to 7 more days.
>
> **What is published**
>
> Totals for a local area and a month, a week after the month ends. Only when at least 20 people contributed for that area, and no figure with fewer than 5 people behind it. The totals are public and free for anyone to reuse.
>
> **Deleting**
>
> You can delete any record you sent, or all of them, from this screen. The totals for that month are worked out again without them within a day. The code that proves the records are yours is kept only on this device. If you clear this app’s data or lose the device, you can no longer delete them yourself. Every record is deleted automatically 90 days after its month ends. From then on that month’s published totals no longer change.
>
> **Who runs it**
>
> Adam Hultman, an individual in Vancouver, not a company. It is a pilot and may be switched off, in which case the records are deleted.
>
> Questions, or a request about your data: (the contact address). The privacy policy.
>
> ☐ I am 19 or older.
>
> [ I agree. Let me choose entries ] [ No thanks ]

The four things the privacy commissioners' joint guidance says must be brought to a person's attention are all on that one screen: what is collected, who it is shared with, why, and the risks (section 5).

### How it behaves

- **Default off, and not a setting.** There is no switch that stays on. Agreeing opens a screen for choosing entries. It sends nothing.
- **Per contribution.** Every time: pick the area, tick entries (none is ticked to begin with), read the table of exactly what would be sent, optionally open "The exact bytes" to see the JSON, press "Send 3 records". The test in [test/e2e/crowd.spec.ts](../test/e2e/crowd.spec.ts) compares the bytes shown with the bytes that leave.
- **Only recent entries can be sent**: this month's, and last month's until the 7th. A closed month cannot be added to.
- **What I have shared.** The device keeps a list of what it sent, with a Delete button on each row and "Delete everything I shared, and stop" below.
- **Withdrawal.** That button deletes every record under this device's pseudonyms, then makes the device forget its secret. The dialog says what happens to published totals. Deleting works even when collection is switched off.
- **"Delete everything" in Setup** withdraws shared records first and refuses to wipe the device if it cannot reach the backend, because afterwards the device could no longer prove the records were its own.
- **A changed consent text asks everyone again.** The text has a version number; a device that agreed to an older one sees the screen again before it can send.

### Deleting without an account

The device makes 32 random bytes once and keeps them. Each month's pseudonym is a keyed hash of the month under that secret, so it cannot be guessed and one month's cannot be linked to another's. The backend stores only a hash of the pseudonym. To delete, the device presents the pseudonym; the backend hashes it and removes the matching rows. Guessing somebody else's means guessing 256 random bits.

Consequences that follow, and are said on the consent screen:

- **Lose the secret, lose the ability to delete.** Clearing site data, a browser that evicts storage, a lost phone. The 90-day limit exists so that this never means "forever". A backup file does not contain the secret: restoring a backup on a new phone does not carry the right to delete what the old phone sent. That is deliberate (a backup is a file people email to themselves), and it is on the decisions list because the other choice is defensible.
- **Nobody can be looked up.** If someone writes asking "what do you hold about me", the honest answer is that the operator cannot tell which rows are theirs, and the complete copy is the "What I have shared" list on their own device. If they still have the device, it can delete. If not, the rows expire. Section 5 flags this for a lawyer, because the access right in BC's law assumes an organization can find a person's information.

### Rejected

- **A sharing switch in Setup.** Convenient, and exactly the "setting that stays on" the earlier note ruled out.
- **Accounts or email.** They would make deletion and access requests easy and would make the dataset a list of people.
- **Putting the secret in backups.** See above.
- **A lower age.** See section 5.

## 3. Abuse and integrity without accounts

A map that can embarrass a builder or a venue will be gamed, and without accounts a "contributor" is whatever a script says it is. What follows separates what is actually limited from what is not.

### What is in place

| Limit                                | Value                                       | What it buys                                                          |
| ------------------------------------ | ------------------------------------------- | --------------------------------------------------------------------- |
| Records per pseudonym per month      | 60                                          | One device cannot bury an area                                        |
| Records per pseudonym per day        | 20                                          | Backfilling a month in one go is slowed                               |
| One pseudonym, one area per month    | enforced twice, in code and in the database | One device cannot vote in several areas                               |
| Requests per network per day         | 60                                          | Guessing and hammering are capped                                     |
| New pseudonyms per network per day   | 5                                           | A script on one connection cannot become a crowd in a day             |
| New pseudonyms per network per month | 8                                           | Nor in a week: 20 contributors need at least three networks           |
| New pseudonyms, everyone, per day    | 200                                         | A flood closes collection until tomorrow instead of filling the table |
| Late entries                         | until the 7th of the next month             | A published month cannot be rewritten                                 |
| Request size, fields, values         | 8 KB, exact keys, fixed lists               | Nothing but the documented record gets in                             |
| Origin check                         | the site's origin only                      | Another website cannot borrow its visitors' browsers                  |

And one thing that matters more than any limit: **every published figure counts contributors, not records.** A share is the average of each contributor's own share, so a contributor with 60 records weighs the same as one with 3, and `m` contributors acting together among `n` honest ones can move a share by at most `m / (n + m)`. The reports-per-week figure is a median. The simulation compares this with the alternatives (section 4).

### What the attack suite found

Each case is a test that runs the real ingestion code against a local database ([backend/test/attack.test.ts](../backend/test/attack.test.ts)). Cases that are not stopped are asserted as working, so nobody can forget them. Results as recorded in [backend/attack-results.json](../backend/attack-results.json):

| Attack                                                                 | Result                                                                                                                                     | Stopped? |
| ---------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------ | -------- |
| One device sends 720 records in 36 requests over 12 days               | 60 stored, 33 requests refused. Night share 25% to 30% (the bound is 1/21). Reports per contributor unchanged                              | Bounded  |
| One pseudonym submits for four areas                                   | Accepted for the first; refused for the second pilot area and for areas outside the pilot                                                  | Yes      |
| A script on one network invents 350 contributors over 7 days           | 8 accepted (5, then 3, then none). Short of the 20 an area needs. Three such networks would be enough                                      | Bounded  |
| Five coordinated devices on five networks among 20 honest contributors | Night share 25% to 20%; afternoon share 25% to 40% (the bound is 5/25). Nothing distinguishes them from five neighbours                    | **No**   |
| 250 addresses on 250 networks in one day                               | 200 accepted, then collection closed for the day for everyone. The invented area was published as "200-499 contributors", night share 100% | **No**   |
| Replaying a captured submission five times                             | Recognised each time; nothing added                                                                                                        | Yes      |
| Backfilling closed months, or filling future ones                      | All refused                                                                                                                                | Yes      |
| Polling the public totals to see a contribution arrive                 | Nothing about an open month is served; afterwards 23 contributors and 20 look the same                                                     | Yes      |
| 100 guessed deletion codes from one network                            | None deleted; 40 refused by the request limit                                                                                              | Yes      |
| Another website posting from its visitors' browsers                    | Refused by origin. A script outside a browser can claim any origin, so this is no defence against scripts                                  | Yes      |

### What is not solved

- **A proxy pool.** A few hundred addresses on different networks cost a few dollars. With them one person can publish an invented area. The daily cap limits how fast, and it is itself a lever: the same person can use it to shut honest contributors out for the day.
- **A small coordinated group.** Five real people who agree to tilt a figure can, by up to the bound. They look exactly like five neighbours with the same complaint, which they may also be.
- **Shared networks.** The per-network limits count a network, not a person. A large building on one provider, or a mobile carrier that puts thousands of customers behind a few addresses, can use up "8 new contributors a month" honestly. Those people will be told to try another connection or wait. This is a real cost to honest users, chosen to make the one-network attack fail, and the number is on the decisions list.
- **Truth.** Nothing checks that a disturbance happened. A record is a claim.

### What was rejected

- **Cloudflare Turnstile**, or any CAPTCHA. It would load a third party's script and frame into an app whose Content Security Policy allows none, and it works by collecting the visitor's IP address, TLS fingerprint and user-agent, which is what this design avoids keeping. It would raise the cost of the proxy attack and it is the first thing to reconsider if a pilot is attacked.
- **Proof of work.** It taxes an honest person's old phone more than an attacker's rented server.
- **Accounts, phone numbers, email confirmation.** Each would work, and each turns the table into a list of people.
- **Weighting measured records above typed ones.** A script can set `measured` to true.
- **Checking that the fields came from a real copy of the app.** There is no such check a script cannot pass.

### What the map may therefore claim

That people shared these reports. Not that they are true, and not that the contributors are distinct people. The map screen says "Nobody checked them" in its first notice, and the privacy policy repeats it. If a pilot area ever shows a figure that looks manufactured, the tool available is to withdraw the area and say so publicly; there is no way to remove only the false rows.

## 4. The statistics

The estimators are in [src/core/crowd/aggregate.ts](../src/core/crowd/aggregate.ts). The backend runs that file, the simulation runs that file, and a backend test checks the two against a known truth. The simulation is [sim/model.ts](../sim/model.ts) and [sim/run.ts](../sim/run.ts); its full results are in [crowd-map-simulation.md](crowd-map-simulation.md), which is generated, and CI fails if a run stops reproducing it.

**Every household in the simulation is invented.** Nobody has measured how often Vancouver households hear a disturbance or what share they would log. The simulation cannot say what a real map would show. It can say how each estimator behaves when the truth is known.

### Findings

**How many contributors before a share means anything.** With contributors drawn from the people most bothered (the realistic case), the published night share is typically 12.5 points from the truth with 5 contributors, 10.4 with 10, 9.6 with 20, 9.1 with 50, 9.0 with 100. It stops improving because the remaining error is not chance. It is bias.

**Self-selection does not average out.** People who log are people who are bothered, and people bothered at night are more bothered. In the model the night share reads about 9 points high at every sample size (about 4 when contributors are drawn without regard to how bothered they are). More contributors make the figure more stable and no more right. The same holds for the rate: a typical contributor logs about 0.6 of what a typical household hears when contributors are the bothered, 0.36 when they are anyone. So a reports-per-week figure is not a disturbances-per-week figure.

**Order between areas survives better than the numbers do.** With 20 contributors per area, the order of areas by night share agrees with the true order at 0.88 (1 is identical, 0 is unrelated), and 0.94 at 50. That holds only while every area has the same kind of contributor. When who contributes differs from area to area, as it would if one area were recruited through a tenants' group and another through a ratepayers' association, agreement on the rate falls to 0.76. The map therefore lists areas by name and says it is not a ranking.

**One contributor per vote is worth more than a robust mean.** With 20 honest contributors, one attacker sending the monthly maximum moves a share computed over all records by 18.6 points, and the per-contributor share by 3.1. Five attackers: 42 points against 13. A trimmed mean, which the plan started with, turned out less accurate (13.2 points typical error against 9.6 at 20 contributors) and no harder to move, so it was dropped. The published estimator is the plain per-contributor average, whose worst case is exactly `m / (n + m)`.

**Why 20 and 5.** At 20 contributors an area shows on average 3.6 of the 4 parts of the day and 5.9 of the 9 kinds, and all four parts in 80% of areas. At 30: 3.9, 6.6, 93%. The threshold of 5 behind each figure costs detail in the places where a figure would rest on a few households.

**Levels.** In the model a true 15 dB difference reads as 7 dB on a poor phone, 13 on a typical one and 15 on a good one. Three ways of combining relative levels across areas were tried. Averaging decibels across phones ranks areas plausibly in the model (0.85 to 0.97 agreement) but depends entirely on the guessed spread of phones. Ranking each record within its own phone, the method the earlier note proposed, carries **no** information about differences between areas, by construction: every phone's ranks have the same distribution. The one comparison that holds up is within a phone: "the same phones read higher at night than by day here", which got the direction right 93 to 100% of the time even with 5 contributors. The model is kind to it, and no real phone has been tested with this app ([testing.md](testing.md)).

### What follows

- The first pilot collects **no level**. The only level statistic worth adding later is the within-phone night-versus-day comparison, as a new record version with its own consent, after the real-phone checks have been done.
- Publish at 20 contributors per area and month, 5 behind any figure.
- Never rank areas. Never show a figure without the number of contributors beside it.

### Wording the results support

| Supportable                                                       | Not supportable                                      |
| ----------------------------------------------------------------- | ---------------------------------------------------- |
| "Between 20 and 49 people shared reports for this area in March." | "This area has more noise complaints than that one." |
| "Of the reports shared, about 40% were between 10 pm and 7 am."   | "40% of the noise here happens at night."            |
| "A typical contributor shared about 2 reports a week."            | "There are 2 disturbances a week here."              |
| "Music or bass was the most common kind among reports shared."    | "Music is the main noise problem here."              |
| "Not enough contributors to show."                                | "It is quiet here."                                  |
| Nothing about decibels.                                           | "It is 62 dB here", "this area is louder".           |

The map screen uses the left column.

## 5. Law

**This section is a reading of primary sources by a language model, on 2026-12-24. It is not legal advice, and the conclusions marked "to confirm" are questions for a BC privacy lawyer before anything is collected.** Statute text was read from the official consolidations; quotations are exact.

### Which law applies

**BC's Personal Information Protection Act (PIPA), [SBC 2003, c. 63](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/03063_01)** (consolidation "current to December 15, 2026", read 2026-12-24).

- Section 3(1): "Subject to this section, this Act applies to every organization." Unlike the federal Act, there is no requirement that the activity be commercial.
- Section 1: "organization" includes "a person", but not "an individual acting in a personal or domestic capacity". Section 3(2)(a) also excludes collection "for the personal or domestic purposes of the individual who is collecting ... and for no other purpose".
- **Reading:** one individual collecting records from strangers and publishing totals is hard to call personal or domestic. The proposal assumes PIPA applies to you as an organization. **To confirm.**

**The federal Personal Information Protection and Electronic Documents Act (PIPEDA), S.C. 2000, c. 5** (Justice Canada consolidation, current to 2026-03-31, last amended 2025-03-04; read 2026-12-24 from the department's published XML at [github.com/justicecanada/laws-lois-xml](https://github.com/justicecanada/laws-lois-xml/blob/main/eng/acts/P-8.6.xml), because [laws-lois.justice.gc.ca](https://laws-lois.justice.gc.ca/eng/acts/P-8.6/) refuses automated requests).

- Section 4(1)(a): Part 1 applies to personal information that an organization "collects, uses or discloses in the course of commercial activities".
- The [Organizations in the Province of British Columbia Exemption Order, SOR/2004-220](https://laws-lois.justice.gc.ca/eng/regulations/SOR-2004-220/FullText.html), section 1: an organization to which BC's PIPA applies "is exempt from the application of Part 1 of the Personal Information Protection and Electronic Documents Act, in respect of the collection, use and disclosure of personal information that occurs within the Province of British Columbia."
- The federal commissioner's page on provincial laws ([priv.gc.ca](https://www.priv.gc.ca/en/privacy-topics/privacy-laws-in-canada/the-personal-information-protection-and-electronic-documents-act-pipeda/r_o_p/prov-pipeda/), read 2026-12-24) says that even in those provinces PIPEDA still applies to "transactions involving personal information transferred across borders".
- **Reading:** a free, non-commercial project is probably outside PIPEDA on section 4(1)(a) alone. If it were ever commercial (a sponsor, paid access to data), storing the data in the United States would raise the cross-border question. **To confirm**, and a reason to keep the project non-commercial.

**A bill that would change the federal picture.** Bill C-36, "An Act to enact the Protecting Privacy and Consumer Data Act, to amend the Personal Information Protection and Electronic Documents Act and to make amendments to other Acts", had first reading on 2026-06-15 and was "At second reading in the House of Commons" when read on 2026-12-24 ([LEGISinfo](https://www.parl.ca/legisinfo/en/bill/45-1/c-36)). It is not law. The bill's text was not read for this proposal. **To confirm** before launch: its status, and whether its application differs for non-commercial projects.

### Is any of it personal information?

PIPA and PIPEDA both define personal information as "information about an identifiable individual" (PIPA adds exclusions for contact and work product information that do not matter here).

- The federal commissioner's [interpretation bulletin](https://www.priv.gc.ca/en/privacy-topics/privacy-laws-in-canada/the-personal-information-protection-and-electronic-documents-act-pipeda/pipeda-compliance-help/pipeda-interpretation-bulletins/interpretations_02/) (page dated 2013-10-11, read 2026-12-24) gives the test: "Information will be about an 'identifiable individual' where there is a serious possibility that an individual could be identified through the use of that information, alone or in combination with other information (Gordon v. Canada (Health), 2008 FC 258 (CanLII)." The judgment itself was not read (CanLII refuses automated requests); the quotation is the commissioner's summary of it.
- The same bulletin: "An Internet Protocol (IP) address can be considered personal information if it can be associated with an identifiable individual."

**Reading, and the position this design takes:**

| What                                                        | Position                                                                                                                                                 |
| ----------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| IP addresses seen in transit, and the hashed network counts | Personal information. Handled as such                                                                                                                    |
| The stored rows                                             | Treated as personal information. Section 1 shows that with outside knowledge a person's rows can be picked out, which looks like a "serious possibility" |
| The published totals                                        | Designed not to be: at least 20 contributors, at least 5 behind a figure, ranges, rounding, no cross-tabulation. **To confirm**                          |

Treating the rows as personal information is the cautious reading, and it costs little, because the design already asks for consent, limits purpose and deletes on a schedule.

### What PIPA would require, and where the design stands

| PIPA                | Requirement                                                                                                        | In this design                                                                                                                                          |
| ------------------- | ------------------------------------------------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------- |
| s. 4(3), 4(5)       | Designate someone responsible; make their title and contact information public                                     | The app cannot be built with a backend unless a contact address is given; it appears on the consent screen and in the policy. **You have to supply it** |
| s. 5                | Policies and practices; a complaint process; information about both on request                                     | Draft: [crowd-map-privacy-policy.md](crowd-map-privacy-policy.md), which includes the complaint route to the OIPC                                       |
| s. 6, 7(1), 10(1)   | Consent, given after being told the purposes, "on or before collecting"                                            | The consent screen, before any request                                                                                                                  |
| s. 7(2)             | Must not require consent beyond what is necessary as a condition of supplying a product or service                 | The app is identical without it                                                                                                                         |
| s. 7(3)             | Consent obtained by "false or misleading information" or "deceptive or misleading practices" is not valid          | The reason the screen says what the server and Cloudflare see, instead of "anonymous"                                                                   |
| s. 9(1), 9(2), 9(4) | Consent can be withdrawn; the person must be told the likely consequences; collection and use must then stop       | Delete one or all; the dialog states the consequences; deleted rows leave the totals within a day                                                       |
| s. 11               | Only for purposes "a reasonable person would consider appropriate in the circumstances"                            | One purpose: published area totals about shared reports. **To confirm** as a judgment                                                                   |
| s. 23               | On request, give an individual their personal information, how it has been used, and to whom it has been disclosed | **A gap to confirm.** The operator cannot find a person's rows. The device's own list is the complete copy, and the policy says so                      |
| s. 24               | Correct errors on request                                                                                          | Delete and send again                                                                                                                                   |
| s. 34               | "reasonable security arrangements"                                                                                 | No public database access at all (the Worker is the only path); strict input checks; hashes in place of codes; no logs; short retention; tests for each |
| s. 35(2)            | Destroy, or make unlinkable, "as soon as it is reasonable to assume that" the purpose is no longer served          | 90 days after the month ends. Schedule: [crowd-map-retention.md](crowd-map-retention.md)                                                                |

**Breach notification.** PIPA has no mandatory breach notification: the consolidation to December 15, 2026 contains no such provision, and the OIPC's guidance ([Competitive Advantage: Compliance with PIPA and the GDPR](https://www.oipc.bc.ca/documents/guidance-documents/2030), March 2018, read 2026-12-24) says "PIPA does not require data breach notification", adding that an organization "may be required to notify affected individuals" to meet section 34. PIPEDA's section 10.1 (report to the commissioner and notify individuals where there is "a real risk of significant harm") would apply only if PIPEDA does. A practical problem either way: **there is nobody to notify individually**, because no contact details are held. The draft policy commits to a public notice on the map screen and in the repository, and to telling the OIPC. **To confirm** that this is adequate.

**Storage outside Canada.** The same OIPC guidance: "PIPA does not explicitly address cross-border transfers of personal information", and organizations "can transfer personal information outside of BC but the requirement to maintain reasonable security measures continues to apply". The residency rules people associate with BC are in the public-sector Act, which does not apply to you. The federal commissioner's [guidelines on processing across borders](https://www.priv.gc.ca/en/privacy-topics/airports-and-borders/gl_dab_090127/) (2009) are written for PIPEDA but state the expectation plainly: the organization stays responsible, "must take all reasonable steps to protect it from unauthorized uses and disclosures while it is in the hands of the third party processor", and "Individuals should expect transparency on the part of organizations when it comes to transferring to foreign jurisdictions." The consent screen names Cloudflare and the United States for that reason. **To confirm:** whether a self-serve agreement with Cloudflare is "contractual or other means" enough (below).

**Age.** The commissioners' [joint guidelines on meaningful consent](https://www.priv.gc.ca/en/privacy-topics/collecting-personal-information/consent/gl_omc_201805/) (issued by the federal, Alberta and BC offices; page modified 2025-08-11, read 2026-12-24) say consent should come from a parent or guardian for "anyone under the age of 13" in the federal office's view, while the BC office does "not set a specific age threshold". BC's age of majority is 19 ([Age of Majority Act](https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/96007_01), s. 1). The consent screen asks people to confirm they are 19 or older: the most cautious line, unverifiable like every such checkbox, and it avoids any question of a minor's capacity. It also excludes 16-year-olds who are kept awake by construction like everyone else. On the decisions list.

**Meaningful consent.** The same guidelines list what must be emphasised: "What personal information is being collected", "With which parties personal information is being shared", "For what purposes", and "Risks of harm and other consequences". The consent screen covers each in a short paragraph and keeps everything on one screen.

### Platform terms

- **Cloudflare [Self-Serve Subscription Agreement](https://www.cloudflare.com/terms/)** (read 2026-12-24; the page announces an updated version effective 2027-01-15, which was not read): "You will comply with all Laws. You agree that you are responsible for determining whether use of the Service will satisfy your individual compliance obligations." Its data processing clause makes Cloudflare a processor under its [Data Processing Addendum](https://www.cloudflare.com/cloudflare-customer-dpa/) (version 6.4, effective 2026-04-03) where content includes personal data as defined by EU, UK and California law. **To confirm:** whether that addendum gives you anything contractual for personal information of people in BC.
- **Cloudflare [Privacy Policy](https://www.cloudflare.com/privacypolicy/)** (effective 2025-11-04): for visitors to a customer's site, "The information processed may include but is not limited to IP addresses, traffic routing data, system configuration information, and other information about traffic". Its retention section gives criteria and no number of days.
- **GitHub Pages** ([limits](https://docs.github.com/en/pages/getting-started-with-github-pages/github-pages-limits), read 2026-12-24) hosts the app itself and would keep doing so. It "is not intended for or allowed to be used as a free web-hosting service to run your online business, e-commerce site, or any other website that is primarily directed at either facilitating commercial transactions or providing commercial software as a service", and has "a soft bandwidth limit of 100 GB per month". A free, non-commercial tool is within that. GitHub would receive nothing new: contributions go from the browser to the backend, not through Pages.
- **City of Vancouver boundaries**: [Open Government Licence – Vancouver](https://opendata.vancouver.ca/pages/licence/), which requires the attribution "Contains information licensed under the Open Government Licence – Vancouver." and grants no right to use the City's name or marks to suggest endorsement. The map screen carries the attribution and says the project is not affiliated with the City.

### For a lawyer

1. Is Adam, running this as an individual, an "organization" under PIPA?
2. Does PIPEDA apply at all to a free, non-commercial project storing data with a US host? What would change that?
3. Are the stored rows personal information? Are the published totals not?
4. How is the section 23 access right met when the operator cannot identify a requester's rows?
5. Is a public notice an adequate response to a breach when nobody can be contacted?
6. Does Cloudflare's self-serve agreement, with or without its addendum, meet the expectation of comparable protection for information stored in the United States?
7. Is "19 or older" the right line, and is a checkbox enough?
8. Could publishing "night music, Strathcona" from unverified reports create any liability towards the people or businesses it implies?
9. What does Bill C-36 change, if it passes?

### Drafts

- [crowd-map-privacy-policy.md](crowd-map-privacy-policy.md): a privacy policy in plain language. A draft: it has not been reviewed by a lawyer and is not in force.
- [crowd-map-retention.md](crowd-map-retention.md): what is kept, where, for how long, and what deletes it.

## 6. Hosting

Three designs were compared. Vendor facts were read from the vendors' own documentation on 2026-12-24; anything not confirmed there is in section 11.

|                                     | Supabase                                                                                                       | Cloudflare Workers + D1                                                                                                                                                   | No server: GitHub issues                                           |
| ----------------------------------- | -------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------ |
| Who can write                       | Anyone holding the public key, limited by row-level policies                                                   | Nobody directly. The Worker is the only door, and there is no public key                                                                                                  | Anyone with a GitHub account                                       |
| Parties that see a contributor's IP | Cloudflare (which fronts Supabase), AWS, Supabase                                                              | Cloudflare                                                                                                                                                                | GitHub (Microsoft)                                                 |
| Platform logging of IP              | API gateway logs record client IP and user-agent; kept 1 day on the free plan; no documented way to switch off | Workers Logs can record the client IP; on by default for new Workers; **can be switched off**, and is in the shipped configuration. Cloudflare's own network data remains | Full: the account name is public                                   |
| Identity required                   | No                                                                                                             | No                                                                                                                                                                        | **Yes**, and it is public with every submission                    |
| Deletion by the contributor         | Yes                                                                                                            | Yes                                                                                                                                                                       | Only a repository admin can delete an issue; edit history persists |
| Data in Canada                      | A Canadian region exists (availability on the free plan not confirmed)                                         | **No.** D1 offers EU, FedRAMP and US jurisdictions; location hints are not guarantees                                                                                     | No                                                                 |
| Free limits                         | 500 MB database, 5 GB egress, 2 projects                                                                       | 100,000 requests a day; 10 ms CPU per request; D1: 5 million rows read and 100,000 written a day, 5 GB                                                                    | 500 content-creating requests an hour                              |
| At the limit                        | A free project is **paused after a week without activity**                                                     | Requests fail until midnight UTC; no bill                                                                                                                                 | Requests refused                                                   |
| First paid step                     | USD 25 a month                                                                                                 | USD 5 a month                                                                                                                                                             | None                                                               |
| Local development                   | Docker                                                                                                         | None needed: the tests run the Worker and a SQLite file in-process                                                                                                        | None                                                               |
| Fit with this repository            | SQL policies in a second language                                                                              | TypeScript; shares one estimator file with the app and the simulation                                                                                                     | Outside it                                                         |

**Recommendation: Cloudflare Workers with D1.**

- Fewer parties see a contributor's address: one, instead of three.
- The one platform log that would hold addresses can be turned off, and is.
- There is no public database credential to leak or misuse. The task asked for "row-level security or the platform's equivalent": here the equivalent is that the database has no public door at all, and the schema adds its own checks and triggers behind the Worker ([backend/migrations/0001_init.sql](../backend/migrations/0001_init.sql)).
- At the free limit it fails closed, with no bill and no pause that would silently stop publication.
- The whole stack runs locally with no account and no Docker.

**What it costs.**

- **Money: USD 0 a month at pilot scale.** A pilot of a few hundred contributors is a few thousand requests a month against an allowance of 100,000 a day. A custom domain is optional (Cloudflare recommends one for production; a `workers.dev` address works) and would cost roughly CAD 15 to 20 a year, an estimate that was not priced. If the daily job outgrows the free plan's CPU limit, the paid plan is USD 5 a month.
- **Data residency: the data is in the United States.** Supabase could keep the database in Canada, with more parties and more logging in front of it. This is a real trade, and it is a decision for you.
- **A dependency on one vendor's edge**, and on its policies for data it keeps about traffic.

**One thing that was not tested:** the free plan allows 10 ms of CPU time per invocation, including the daily job, and the local emulator does not enforce it. On a laptop the aggregation takes about 0.9 ms for an area with 200 contributors and 2.5 ms for 1,000. The daily job does that for every area and every held month, so a two-area pilot should fit and a city-wide map would not. If it fails, publication stops updating; nothing leaks and nothing is lost. The fixes are to split the job or pay USD 5 a month.

**Rejected: the no-server design.** It was worth considering because it needs no backend at all. It fails the first requirement: it needs an account, and it publishes who submitted what and when, permanently. GitHub's acceptable use policies also prohibit misuse of personal information.

**Also looked at and set aside:** Fly.io (its Toronto region is scheduled to close in 2027) and Deno Deploy (regions are US, EU or global).

## 7. Open data

- **What is opened:** the published totals only. Never the rows.
- **Format:** the JSON the map itself reads, `GET /v1/cells`, described in [aggregate.ts](../src/core/crowd/aggregate.ts) as `CellsDocument`: for each published month, for each area with enough contributors, the contributor range, reports per contributor per week, and five breakdowns of shares. A CSV with one line per month, area, breakdown and category can be generated from it and should ship with the pilot; it is not written yet.
- **Minimum cell sizes:** an area and month needs 20 contributors. A figure needs 5 contributors with a record in it. With one figure withheld a second is withheld. Shares are rounded to 5 points and contributor counts are ranges. No cross-tabulations exist in the published file.
- **Licence: CC0 1.0 is recommended** for the totals ([legal code](https://creativecommons.org/publicdomain/zero/1.0/legalcode.en)). The totals are facts about what people shared; attribution stacking helps nobody, and a share-alike licence (ODbL) would make it harder for a city or a researcher to combine them with anything. The alternative is [CC BY 4.0](https://creativecommons.org/licenses/by/4.0/legalcode.en) if you want credit to travel with the data. The area boundaries are not yours to relicense: they stay under the City's licence, and the data file refers to areas by name only.
- **A notice travels with the file.** The JSON should carry, and the CSV should begin with, the same sentences the map shows: unverified reports, self-selected contributors, not a measure of noise, not a ranking.
- **Withdrawal after publication.** Totals change while records are held and are final after 90 days. Copies made by others cannot be recalled. The consent screen says the totals are public and free to reuse.

## 8. A pilot

**Where: one or two large areas.** The proposal suggests **Mount Pleasant** and the **West End**, for reasons that have nothing to do with where anyone lives:

- Both have many households (about 18,000 and 31,000 in 2016), so 20 contributors is one household in 900 or 1,500, and a published figure describes a group that is hard to narrow down.
- Both are dense and largely rented, which is who the app was written for.
- Between them they have construction, nightlife and traffic, so the kinds breakdown has something to show.

If you live in one of them, that is a reason for caution, not convenience: early contributors would be people who know you. Pick the areas yourself; the backend takes any list.

**Threshold:** 20 contributors per area and month, 5 behind each figure, as built. Do not lower it to get a first map sooner.

**Recruiting honestly.** A line in the app's Report screen and the README. A post, in your own words, wherever you would normally mention a project. If a tenants' group or a neighbourhood house is interested, a short note they can pass on. What to say each time: it is one person's pilot; here is exactly what is sent; it is not a complaint to the City and nobody will act on it; the figures will describe the people who contribute and nothing more; you can delete what you sent. What not to do: pay or reward contributions, recruit only among people with one grievance, or seed the map with your own entries from several devices.

**Success, after three full months:**

- At least one area published in at least two of the three months.
- No complaint to you or the OIPC that the consent screen misled anyone.
- No published figure that you believe was manufactured.
- At least a few people who say the map told them something.

**Stop, delete everything and say so publicly, if:**

- Fewer than 20 contributors in every pilot area in each of the three months. The honest reading is that not enough people want this.
- A manufactured area is published and cannot be told from a real one.
- Someone shows that a person was identified from anything published.
- Costs appear that you did not agree to.
- Cloudflare changes its terms or its logging in a way the consent screen no longer describes, and the screen cannot be made true again.

Stopping is three steps: set `ACCEPTING` to `false`, delete the database, and rebuild the app without the backend address so that the demo returns. Deletion requests keep working until the database is gone.

## 9. Switching it on

Nothing below has been done, and nothing below should be done by an agent. Each step is yours.

1. Make the decisions in section 10, and have a lawyer look at section 5.
2. Finalise the privacy policy and the retention schedule, with your contact address in them.
3. Create a Cloudflare account, or use one you have. In `backend/`: `npx wrangler d1 create noise-log-crowd`, and put the database id it prints into `wrangler.jsonc` in place of the row of zeros.
4. `npx wrangler d1 migrations apply noise-log-crowd --remote`.
5. In `wrangler.jsonc`, set `PILOT_AREAS` (for example `"Mount Pleasant|West End"`) and leave `ACCEPTING` as `"false"`. `npx wrangler deploy`.
6. In the Cloudflare dashboard, confirm that Workers Logs, Logpush and traces are off for the Worker, and that no analytics product is attached to its hostname.
7. Check it from outside: `GET /v1/status` says `accepting: false`; a `POST /v1/contributions` is refused with `not-accepting`.
8. Build the app against it on your own machine, not in CI: `NOISE_LOG_CROWD_ORIGIN=https://(the worker's address) NOISE_LOG_CROWD_CONTACT=(your address) npm run build:web`, open it locally, and walk through consent, send, delete.
9. Only then: set `ACCEPTING` to `"true"` and deploy; add the two variables to the build step of the deploy job in `.github/workflows/ci.yml`; change the README's "built, not switched on" section and the sentence in the app that says nothing leaves the device, in the same commit. A test (`test/unit/crowd-build.test.ts`) will fail on purpose when the workflow sets the variable, so that this cannot happen by accident; update it in that commit too.

From that commit on, "nothing leaves the device" is no longer unconditionally true, and the README, SECURITY.md and the app's own text have to say what is true instead: nothing leaves unless you choose to share, and then exactly this.

## 10. Decisions only you can make

Yes or no, or pick one. The proposal's recommendation is in bold where it has one.

1. **Are you willing to be the operator**, personally, of a small dataset about when people in two neighbourhoods are disturbed? Yes / No / Only with a partner organization. The earlier note said no. The pilot is small and short-lived by design, but the question is yours.
2. Will you have a BC privacy lawyer review section 5 and the draft policy before launch? **Yes** / No.
3. Host: **Cloudflare Workers + D1 (free, data in the US)** / Supabase in Canada (more parties and logging in front, paused when idle on the free plan) / do not host.
4. Pilot areas: **Mount Pleasant and West End** / others (which?).
5. Publication threshold: **20 contributors, 5 behind a figure** / higher.
6. Retention of rows: 30 days / **90 days** / 180 days after the month ends. Shorter is safer and shortens the window in which a deletion can still change the totals.
7. The month-long count of new contributors per network: **keep it** (one home connection cannot fill an area alone; a scrambled network count is held for up to a month; honest people on shared networks are sometimes refused) / drop it (two-day counts only; one connection can invent 20 contributors in four days).
8. If kept, how many new contributors per network per month: 5 / **8** / 15.
9. Minimum age on the consent screen: 13 / 16 / **19**.
10. Should a backup carry the deletion secret, so a new phone can delete what the old one sent? Yes / **No**.
11. Licence for the published totals: **CC0** / CC BY 4.0.
12. The contact address shown to contributors: (yours to supply; it will be public).
13. A custom domain for the backend, or the free `workers.dev` address? Domain / **workers.dev for the pilot**.
14. If the pilot is attacked, are you willing to add Cloudflare Turnstile, which means third-party code in the app? Yes / **No, stop the pilot instead**.
15. Collect a level later, after real-phone testing, as the within-phone night-versus-day comparison? Yes / **Decide after the pilot** / Never.
16. Pilot length before the stop-or-continue decision: **3 months** / other.

## 11. What has not been verified

- **No real phone has used any of this.** The consent and sharing screens were tested in desktop browser engines at a phone-sized window.
- **Nothing has run on Cloudflare.** The backend was tested in Cloudflare's local runtime (`workerd`, through Miniflare and `wrangler dev --local`) with a local SQLite file. Production differs at least in: the CPU limit, which the emulator does not enforce; the real `CF-Connecting-IP` header; D1's behaviour under concurrent writes; and whatever Cloudflare adds in front of a `workers.dev` address.
- **The 2016 census is ten years old.** The City's 2021 local area profile could not be downloaded (its file server refused the request and no archived copy exists). Section 1's ratios would move a little; the conclusion would not.
- **The census file was read from an Internet Archive capture**, not from the City directly.
- **How long Cloudflare keeps IP addresses from traffic** is not stated in its current privacy policy.
- **Vendor facts not confirmed in vendor documentation:** whether Supabase's Canadian region is available on its free plan; whether Supabase's gateway logging can be disabled; whether Cloudflare's rate-limiting binding is available on the free plan; the price of a domain.
- **Cloudflare's agreement effective 2027-01-15** was announced on the page and not read.
- **The text of Bill C-36** was not read; only its status.
- **Gordon v. Canada (Health)** is quoted from the commissioner's bulletin, not from the judgment.
- **Every legal conclusion in section 5.**
- **Every number in section 4** comes from invented households.
- **The simulation's model of phones** is a guess.
- **Whether anyone wants this.** That is what a pilot is for.
