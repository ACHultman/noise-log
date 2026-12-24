# Shared map: privacy policy (DRAFT, not in force)

**This is a draft.** Nothing is being collected. No backend exists. This text has not been reviewed by a lawyer. It is here so that Adam Hultman can read, with the [proposal](crowd-map-proposal.md), exactly what contributors would be told before deciding whether to run a pilot. Parts in [square brackets] are for him to fill in.

It covers only the optional shared map. The rest of noise-log sends nothing anywhere, and this policy does not change that.

## Who is responsible

Adam Hultman, an individual in Vancouver, British Columbia, runs the shared map as a pilot. He is the person responsible for how it handles personal information.

Contact: [email address]. Use it for questions, requests and complaints.

## What you send, if you choose to

Nothing is sent unless you open the sharing screen, agree, tick entries and press Send. Each time, you see the exact records first.

For each entry you choose:

- the month
- whether it was a weekday or a weekend
- the part of the day: night (10 pm to 7 am), morning, afternoon or evening
- the kind of noise
- one of three lengths: under 5 minutes, 5 to 60 minutes, over an hour
- whether it was measured with the microphone or typed from memory

With them:

- the local area you pick, one of the City of Vancouver's 22
- a random code made on your device, different every month, and a random id for each record

## What is never sent

Audio. Anything you typed. Your name, address or location. The date, the hour or the exact length. Any level in decibels. Anything about your phone or browser. The rest of your log.

## What the server sees anyway

- **Your IP address.** Every internet connection shows it to the receiver. The server uses it only to limit abuse. It keeps a scrambled form of the network part of the address, with a count of requests and of new contributors, for up to two days, and a count of new contributors from that network until the month ends. The scrambling uses a key kept in the same database, so it hides addresses from casual view and from an old copy of the database. It would not stop the operator or the host from working out which networks sent something during those days.
- **How many records your code sent on a day**, for up to two days. The time a record arrived is not stored.
- **Your address is not stored with your records.**
- **The hosting company.** The server runs on Cloudflare, a company in the United States, and the database is stored in the United States. Cloudflare carries every request and keeps its own records about traffic under [its privacy policy](https://www.cloudflare.com/privacypolicy/), which does not say for how long. Its optional request logs are switched off for this service. Information stored in the United States can be reached by courts and authorities there under their laws.
- **The host's restore history.** Cloudflare can restore the database to how it was at any moment in the previous 7 days. So whatever this policy says is deleted is gone from the live database at that point, and gone from that history up to 7 days later.

No cookies. No analytics. No advertising. No account.

## Why it is collected

One purpose: to publish totals of what people chose to share, by local area and month, so that residents can see when and what kinds of noise people report.

It is not used to contact you, to identify you, to make any decision about you, or for anything else. It is not sold. The records are not given to anyone.

## What is published

A week after a month ends, for each area where at least 20 people contributed: roughly how many people contributed, roughly how many reports a typical contributor shared, and what share of reports fell in each part of the day, on weekdays or weekends, in each kind and each length. A figure is left out if fewer than 5 people are behind it.

The totals are public and are released for anyone to reuse [under CC0]. Once published they can be copied by anyone.

The totals describe the reports people shared. Nobody checks the reports.

## How long it is kept

- Your records: until 90 days after the end of the month they belong to, then deleted automatically.
- The scrambled network counts: two days; one of them until the month ends.
- Published totals: indefinitely. They are recalculated daily while the records behind them exist, and are final after that.

The full schedule is in [crowd-map-retention.md](crowd-map-retention.md).

## Deleting, and withdrawing your consent

On the sharing screen you can delete any record you sent, or all of them. Deletion from the live database is immediate (see the note on the host's restore history above). The published totals for that month are recalculated without your records within a day, unless the month's records had already reached 90 days and been deleted, in which case the totals are final.

Deleting works because your device keeps a secret that proves the records are yours. **If you clear the app's data, or lose the device, you can no longer delete them yourself,** and neither can the operator, who cannot tell which records are yours. They are deleted at 90 days regardless.

Withdrawing has no other consequence. The app works the same.

## Seeing or correcting what is held about you

The list under "What I have shared" on your device is a complete copy of what you sent. The operator has no name, address or account for you and cannot look your records up. If you ask, you will be told this, and how the records are used, which is as described here. They have been disclosed to nobody; Cloudflare stores them as the host.

To correct a record, delete it and send it again.

## Age

The shared map is for people aged 19 and over. Do not use it if you are younger.

## Security

Records can be written only through one small program that accepts the exact fields listed above and refuses everything else. The database has no public access. The codes that prove ownership are stored only as hashes. There are no logs of requests. The code is public in this repository, with its tests.

If records were ever exposed or lost, nobody could be told individually, because no contact details are held. A notice would be posted on the map screen and in this repository, saying what happened and what it means, and the Office of the Information and Privacy Commissioner for British Columbia would be told.

## Complaints

Write to the contact address first. You will get an answer within 30 days. If you are not satisfied, you can complain to the [Office of the Information and Privacy Commissioner for British Columbia](https://www.oipc.bc.ca/).

## Changes

If what is collected, why, or who can see it changes, the app will ask you to agree again before you can send anything more. Earlier versions of this policy stay in the repository's history.

## If the pilot ends

Collection is switched off, every record is deleted, and a notice says so. Published totals remain public.
