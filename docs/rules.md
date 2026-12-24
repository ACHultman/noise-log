# Local rules as data

This is information, not legal advice.

The rules live in `src/core/rules/`: `vancouver.ts` (City of Vancouver), `bc.ts` (strata and tenancy, British Columbia), `recording.ts` (recording audio, and tribunal decisions). The app's Rules screen, the report and the MCP server all read from them. Nothing about a rule is written anywhere else.

## The shape

```ts
interface Rule {
  id: string;
  topic:
    | 'quiet-hours'
    | 'construction'
    | 'general'
    | 'levels'
    | 'measurement'
    | 'complaint'
    | 'strata'
    | 'tenancy'
    | 'recording';
  heading: string;
  summary: string; // plain words; must be supported by the quote
  quote: string; // the source's words, verbatim
  source: {
    title: string;
    section: string;
    url: string;
    readOn: string; // the day I read it
    readVia?: string; // where I read it, if not at the url
    currentTo: string | null; // the currency date the source states
  };
}
```

A `Jurisdiction` adds two schedules, night hours and permitted construction hours, as minutes after midnight for weekdays, Saturdays, and Sundays and holidays; a function giving the holidays of a year; and `notVerified`, a list of things I looked for and could not confirm. Another city is another file of the same shape, added to `JURISDICTIONS` in `index.ts`.

## How the data is kept honest

- `test/unit/rules.test.ts` fails if any rule lacks a quote, a section, an https link to a publisher of primary law, or a read date; if a rule read somewhere other than its address does not say so; or if the hours in the schedules are not the hours in the quoted text.
- On 2026-12-24 a script compared every quote with the copy of its source saved that day. 40 of 40 matched, comparing letters, digits, `$` and `%` and ignoring spacing and punctuation. The saved copies are not in the repository; they are other people's documents.
- Holidays are computed (`holidays.ts`), with the 2026 dates and the movable ones in other years under test.

## What is covered

### City of Vancouver

Noise Control By-law No. 6555, https://bylaws.vancouver.ca/6555c.PDF. The City's site refuses automated requests. The live PDF, consolidated to December 15, 2026 (By-law No. 14962), was read on screen in a browser. The quotes were copied from the Internet Archive's capture of the July 14, 2026 consolidation and compared with the live Parts 1 to 5 by eye. No difference was seen in any section, hour or figure. That is a careful read, not a machine comparison, and the app says so.

| Rule                                                                                                              | Section        |
| ----------------------------------------------------------------------------------------------------------------- | -------------- |
| Daytime is 7 am to 10 pm on weekdays and Saturdays, 10 am to 10 pm on Sundays and holidays; the rest is nighttime | s. 1.2         |
| What a holiday is                                                                                                 | s. 1.2         |
| Construction on private property: 7:30 am to 8 pm weekdays, 10 am to 8 pm Saturdays, none on Sundays or holidays  | s. 3.1(h)(ii)A |
| 85 dBA limit for construction beside homes                                                                        | s. 3.1(h)(i)   |
| Exceptions of up to 180 days                                                                                      | s. 4.4         |
| The sign a site must post                                                                                         | s. 3.3         |
| Music, raised voices and off-hours construction "clearly audible" from other premises, at any hour                | s. 3.2(c)      |
| Power equipment: banned at night, 77 dBA by day                                                                   | s. 3.1(e)      |
| Bass from commercial premises: 70, 65 and 55 dBC                                                                  | s. 3.1(a)      |
| Continuous sound limits, quiet zone: 55 dBA day, 45 dBA night                                                     | s. 2.1         |
| The decibel limits do not apply between homes in one building                                                     | s. 4.3(a)      |
| An "approved sound meter" is a calibrated Type 2 integrating meter                                                | s. 1.2         |
| Fines of $250 to $10,000                                                                                          | s. 5.2         |

Also: Animal Control By-law No. 9150, s. 4.12 (barking), and five entries on complaining to the City, from van311.ca and vancouver.ca pages read in a browser the same day: the Van311 noise form, the 3-1-1 phone hours, the police non-emergency line after hours, the form's referral of strata residents to their strata, and the barking-dog log as the one place the City describes a log.

Two things worth knowing that surprised me. Night hours are not a curfew: they switch the decibel tables and ban power equipment, but the rule on music and raised voices has no time of day in it. And between two homes in one building the decibel limits do not apply at all, so a measured level was never going to decide that kind of dispute.

### British Columbia

| Rule                                                                        | Source                                                                                                                                                                       |
| --------------------------------------------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Standard strata bylaw 3(1): no nuisance, no unreasonable noise              | Strata Property Act, Schedule of Standard Bylaws, https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/98043_18                                                   |
| A strata must give written particulars and a chance to answer before fining | Strata Property Act, s. 135(1), https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/98043_07                                                                     |
| Maximum fines                                                               | Strata Property Regulation, s. 7.1, https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/43_2000                                                                  |
| The Civil Resolution Tribunal hears strata claims                           | Civil Resolution Tribunal Act, s. 121(1), https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/12025_01                                                           |
| A tenant's right to quiet enjoyment                                         | Residential Tenancy Act, s. 28, https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/02078_01                                                                     |
| What counts as a breach, and the landlord's duty once aware                 | RTB Policy Guideline 6 (August 2016), https://www2.gov.bc.ca/assets/gov/housing-and-tenancy/residential-tenancies/policy-guidelines/gl06.pdf                                 |
| Keep a written record of dates and times                                    | Government of BC, "Peace, quiet and privacy during a tenancy", https://www2.gov.bc.ca/gov/content/housing-tenancy/residential-tenancies/during-a-tenancy/peace-quiet-privacy |

The Acts are current to December 15, 2026 and the Regulation to December 22, 2026, by their own banners.

Recording law and tribunal decisions are in `recording-law.md`.

## Looked for and not confirmed

These are in the data as `notVerified` and shown on the Rules screen.

- The by-law quotes were not compared with the live consolidation by machine.
- The by-law's schedules (zone lists and maps) were not read in the live version. The app does not say which zone an address is in.
- What the Van311 form asks on its Details step. Reading it would have meant starting a real report.
- Any City guidance on keeping a log for noise other than barking dogs.
- The name "VanConnect". The City's pages now call the site and app Van311.
- Whether Thanksgiving counts as a holiday under the by-law. It is not named; the app counts it under the clause for days fixed by Parliament or the Legislature.
- Any requirement that a tenant complain to a landlord in writing.

## Keeping it current

A by-law changes. Each rule carries the date it was read, and the app shows that date beside the rule. Before relying on a rule, open its link.
