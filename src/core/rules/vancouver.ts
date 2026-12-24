import { vancouverHolidays } from './holidays.ts';
import { BC_RULES } from './bc.ts';
import type { Jurisdiction, Rule, Source } from './types.ts';

/**
 * City of Vancouver, British Columbia.
 *
 * The by-law is quoted from the City's own consolidation. The hours in
 * `quietHours` and `constructionHours` are those quotes turned into numbers;
 * the tests check that the two agree.
 */

const READ = '2026-12-24';

const BROWSER = 'a desktop browser, by eye; the City\u2019s site refuses automated access';

const bylaw = (section: string): Source => ({
  title: 'City of Vancouver Noise Control By-law No. 6555',
  section,
  url: 'https://bylaws.vancouver.ca/6555c.PDF',
  readOn: READ,
  readVia:
    'the live PDF on screen in ' +
    BROWSER +
    '. The quoted words were copied from the Internet Archive capture of the July 14, 2026 consolidation (https://web.archive.org/web/20260914125711id_/https://bylaws.vancouver.ca/6555c.PDF) and compared with the live Parts 1 to 5 by eye, not by a text comparison',
  currentTo: 'consolidated for convenience only to December 15, 2026, including By-law No. 14962',
});

const cityPage = (title: string, section: string, url: string): Source => ({
  title,
  section,
  url,
  readOn: READ,
  readVia: BROWSER,
  currentTo: null,
});

const H = 60;

const RULES: Rule[] = [
  {
    id: 'van-daytime',
    topic: 'quiet-hours',
    heading: 'Daytime and nighttime',
    summary:
      'Daytime is 7 am to 10 pm on weekdays and Saturdays, and 10 am to 10 pm on Sundays and holidays. Everything else is nighttime. Night changes the decibel limits and bans power equipment. It is not a curfew: the rule on music and raised voices below applies at any hour.',
    quote:
      'unless otherwise provided in this by-law, from 7:00 a.m. to 10:00 p.m. on any weekday or Saturday, and from 10:00 a.m. to 10:00 p.m. on any Sunday or holiday',
    source: bylaw('s. 1.2, "daytime" (a); "nighttime" is defined as any time not daytime'),
  },
  {
    id: 'van-holiday',
    topic: 'quiet-hours',
    heading: 'What counts as a holiday',
    summary:
      'Sundays, the named statutory holidays, Easter Monday and December 26, and any day proclaimed a public holiday. This app counts the named days and Thanksgiving, each on its calendar date.',
    quote:
      'Canada Day, Victoria Day, British Columbia Day, Labour Day, National Day for Truth and Reconciliation, Remembrance Day, Family Day and New Year\u2019s Day',
    source: bylaw(
      's. 1.2, "holiday" (b); (a) adds Sunday, Christmas Day, Good Friday and Easter Monday, (c) December 26',
    ),
  },
  {
    id: 'van-construction-hours',
    topic: 'construction',
    heading: 'Construction on private property',
    summary:
      'Construction noise that disturbs the public is prohibited except from 7:30 am to 8 pm on weekdays and 10 am to 8 pm on Saturdays. None is permitted on Sundays or holidays. Construction on a street has different hours.',
    quote:
      'from 7:30 a.m. to 8:00 p.m. on any weekday that is not a holiday, or from 10:00 a.m. to 8:00 p.m. on any Saturday that is not a holiday',
    source: bylaw('s. 3.1(h)(ii)A'),
  },
  {
    id: 'van-construction-level',
    topic: 'construction',
    heading: 'A level limit for construction beside homes',
    summary:
      'Even within permitted hours, continuous construction sound next to residential premises is limited to 85 dBA at the property line.',
    quote:
      'the continuous sound level of which exceeds a rating of 85 dBA on an approved sound meter when measured at the property line of the parcel of land where the construction is taking place',
    source: bylaw('s. 3.1(h)(i)'),
  },
  {
    id: 'van-construction-exception',
    topic: 'construction',
    heading: 'A site can hold an exception',
    summary:
      'The Chief Building Official can permit construction outside the hours, for up to 180 days. Work outside the hours is not always a breach; the city can say whether a site has an exception.',
    quote:
      'may give consent in writing to carry on any such works or events outside the prescribed limits and upon such terms as the Chief Building Official or Chief Licence Inspector determines, except that an exception must not be granted for a period longer than 180 days',
    source: bylaw('s. 4.4'),
  },
  {
    id: 'van-construction-sign',
    topic: 'construction',
    heading: 'The sign on a construction site',
    summary:
      'A site must post a sign naming the general contractor, a person to phone during working hours, and the City\u2019s contact for complaints.',
    quote:
      'the name and telephone number of an individual representative of that general contractor that persons may contact during all on-site working hours, and the City\u2019s contact information for complaints',
    source: bylaw('s. 3.3(a)(iv)'),
  },
  {
    id: 'van-audible-from-premises',
    topic: 'general',
    heading: 'Music, raised voices and construction heard from another premises',
    summary:
      'These are prohibited when clearly audible to someone not on the same premises, with no decibel figure involved: raised voices at a gathering, music or amplified sound from non-commercial premises, and construction outside permitted hours. The rule has no time of day in it. Each unit in a building is its own premises.',
    quote:
      'the following noises or sounds emanating from premises when they are clearly audible to an individual or member of the public who is not on the same premises',
    source: bylaw('s. 3.2(c); "premises" is defined in s. 1.2'),
  },
  {
    id: 'van-power-equipment',
    topic: 'general',
    heading: 'Power equipment',
    summary:
      'Lawn and maintenance equipment, including pressure washers and hand power tools, is prohibited at night, and limited to 77 dBA by day.',
    quote:
      'the noise or sound made by power equipment: (i) during the nighttime, or (ii) during the daytime that exceeds a rating of 77 dBA on an approved sound meter when received at the greater of 15.2 m or a point of reception',
    source: bylaw('s. 3.1(e)'),
  },
  {
    id: 'van-bass',
    topic: 'levels',
    heading: 'Bass from commercial premises has its own C-weighted limits',
    summary:
      'For a bar, club or shop: 70 dBC by day and 65 dBC at night at the point of reception, and 55 dBC inside a home that shares a building or wall with it, each over three minutes. The by-law measures bass in dBC because dBA discounts it.',
    quote:
      'exceeds a rating of 55 dBC on an approved sound meter for a period of three minutes in such residential premises at the centre of the living room or bedroom which is closest to the commercial premises',
    source: bylaw('s. 3.1(a)(iii); (i) and (ii) give 70 dBC daytime and 65 dBC nighttime'),
  },
  {
    id: 'van-quiet-zone-levels',
    topic: 'levels',
    heading: 'Limits for continuous sound',
    summary:
      'For a source in a quiet zone, continuous sound received in a quiet zone may not exceed 55 dBA by day or 45 dBA at night. Other zones have higher limits (ss. 2.2, 2.3). Which zone an address is in depends on the by-law\u2019s schedules, which this app does not hold.',
    quote:
      'during the nighttime: (i) exceeds a rating of 45 dBA on an approved sound meter when received at a point of reception within a quiet zone',
    source: bylaw('s. 2.1(b)(i); s. 2.1(a)(i) gives 55 dBA for daytime'),
  },
  {
    id: 'van-same-building',
    topic: 'levels',
    heading: 'The decibel limits do not apply between homes in one building',
    summary:
      'Where the sound comes from residential premises and is heard in the same building, the by-law\u2019s sound levels do not apply. What applies between neighbours in a building is the "clearly audible" rule above, and the strata or tenancy rules.',
    quote:
      'a person may make, cause or permit to be made or caused, a noise or sound that exceeds the sound levels set out in this by-law where such noise or sound: (a) emanates from residential premises and the point of reception is in the same building',
    source: bylaw('s. 4.3(a)'),
  },
  {
    id: 'van-approved-meter',
    topic: 'measurement',
    heading: 'What the by-law means by a measurement',
    summary:
      'Every limit in the by-law is a reading on an approved sound meter: a calibrated Type 2 integrating meter, on slow response. A phone is not one, so nothing this app records is a by-law measurement.',
    quote:
      'an ANSI or IEC Type 2 precision integrating meter that is calibrated for the measurement of sound',
    source: bylaw('s. 1.2, "approved sound meter"'),
  },
  {
    id: 'van-penalty',
    topic: 'general',
    heading: 'Penalties',
    summary:
      'A fine of $250 to $10,000 for each offence, with a $500 minimum for construction outside permitted hours.',
    quote:
      'is liable to a fine and penalty of not more than $10,000.00 and not less than $250.00 for each offence',
    source: bylaw('s. 5.2'),
  },
  {
    id: 'van-dogs',
    topic: 'general',
    heading: 'Barking is under a different by-law',
    summary:
      'The Noise Control By-law says nothing about animals. Barking and howling are covered by the Animal Control By-law, with an "easily hear" and "disturbs unreasonably" test and no decibel figure.',
    quote:
      'a barking or howling dog that a person not on the same premises can easily hear and that disturbs or tends to disturb unreasonably the quiet, peace, rest, enjoyment, comfort or convenience of such person',
    source: {
      title: 'City of Vancouver Animal Control By-law No. 9150',
      section: 's. 4.12',
      url: 'https://bylaws.vancouver.ca/9150c.PDF',
      readOn: READ,
      readVia:
        'the live PDF on screen in ' +
        BROWSER +
        '. The quoted words were copied from the Internet Archive capture (https://web.archive.org/web/20260913085040id_/https://bylaws.vancouver.ca/9150c.PDF) of the same consolidation',
      currentTo: 'consolidated for convenience only to November 5, 2025',
    },
  },
  {
    id: 'van-report-online',
    topic: 'complaint',
    heading: 'Reporting to the City',
    summary:
      'The City takes noise reports through its Van311 site and app, and by phone at 3-1-1. The online form starts by asking which kind of noise it is. I read the form as far as its Location step and did not read the Details step.',
    quote:
      'Specify type of noise: * Animals (dogs, chickens) Business or people Construction or mechanical Filming or events (including BC Place and PNE) Other (waste haulers, alarms, maintenance holes, busking etc.)',
    source: cityPage(
      'Van311, "Noise concern (construction, events, businesses)"',
      'section "Specify type of noise"',
      'https://van311.ca/services/noise',
    ),
  },
  {
    id: 'van-report-phone',
    topic: 'complaint',
    heading: '3-1-1 by phone',
    summary:
      'The line is staffed 7 am to 7 pm on weekdays and 8 am to 5 pm on weekends and holidays. A 6 am problem cannot be phoned in to the City as it happens.',
    quote:
      'Phone: 3-1-1 (604-873-7000) Monday to Friday: 7am to 7pm Weekends and holidays: 8am to 5pm',
    source: cityPage(
      'City of Vancouver, "Contact the City"',
      'section "Report an issue or request a service"',
      'https://vancouver.ca/your-government/contact-the-city-of-vancouver.aspx',
    ),
  },
  {
    id: 'van-report-after-hours',
    topic: 'complaint',
    heading: 'After hours the City points to the police non-emergency line',
    summary:
      'On weekday evenings, weekends and holidays the City says to phone the police non-emergency number, and that the police help when they have the resources.',
    quote:
      'If the City helps with your noise issue and today is a: Weekday after 4:30pm Weekend anytime Holiday anytime then phone Vancouver Police Department non-emergency at 604-717-3321. The police assist with noise concerns when resources are available.',
    source: cityPage(
      'City of Vancouver, "Manage noise"',
      'section "Get help with noise concerns after hours"',
      'https://vancouver.ca/home-property-development/manage-noise.aspx',
    ),
  },
  {
    id: 'van-report-strata',
    topic: 'complaint',
    heading: 'The City sends strata residents to their strata',
    summary:
      'If the noise is from people or a business inside your own strata building, the City\u2019s form stops and refers you to the strata corporation and the Civil Resolution Tribunal.',
    quote:
      'The Strata Corporation has bylaws in place to address issues such as noise, unauthorized renovation, and use. If you feel the Strata Corporation is not taking proactive measures to address concerns regarding a strata lot, limited common property and common property, Civil Resolution Tribunal (CRT) can assist',
    source: cityPage(
      'Van311, "Noise concern (construction, events, businesses)"',
      'section shown after answering that the concern is within your strata building',
      'https://van311.ca/services/noise',
    ),
  },
  {
    id: 'van-report-log',
    topic: 'complaint',
    heading: 'What the City asks a complainant to record',
    summary:
      'The only place I found the City describing a log is for barking dogs: day, time, duration and the effect on you, kept for two weeks. Anonymous reports are recorded but not investigated, and if charges follow you attend court and are identified. I found no equivalent page for other noise.',
    quote:
      'Use the log (called a barking package) to record the day, time, and duration of barking, and impact it has on you.',
    source: cityPage(
      'City of Vancouver, "Barking dogs"',
      'section "If the barking continues, record it as evidence for possible legal action"',
      'https://vancouver.ca/home-property-development/dogs.aspx',
    ),
  },
];

export const vancouver: Jurisdiction = {
  id: 'ca-bc-vancouver',
  name: 'City of Vancouver',
  quietHours: {
    ruleId: 'van-daytime',
    label: 'Nighttime under the Noise Control By-law',
    windows: {
      weekday: [
        { start: 0, end: 7 * H },
        { start: 22 * H, end: 24 * H },
      ],
      saturday: [
        { start: 0, end: 7 * H },
        { start: 22 * H, end: 24 * H },
      ],
      'sunday-holiday': [
        { start: 0, end: 10 * H },
        { start: 22 * H, end: 24 * H },
      ],
    },
  },
  constructionHours: {
    ruleId: 'van-construction-hours',
    label: 'Construction noise permitted on private property',
    windows: {
      weekday: [{ start: 7 * H + 30, end: 20 * H }],
      saturday: [{ start: 10 * H, end: 20 * H }],
      'sunday-holiday': [],
    },
  },
  holidays: { ruleId: 'van-holiday', forYear: vancouverHolidays },
  rules: [...RULES, ...BC_RULES],
  notVerified: [
    'The by-law quotes were copied from an archived copy of the July 14, 2026 consolidation. The live December 15, 2026 consolidation was read on screen and no difference was seen in Parts 1 to 5, but the two were not compared by machine.',
    'The by-law\u2019s schedules (zone lists and maps) were not read in the live version. The app does not say which zone an address is in.',
    'What the Van311 noise form asks on its Details step. I stopped at the Location step so as not to file anything.',
    'Any City guidance on keeping a log for noise other than barking dogs. I found none on the pages I read.',
    'The name "VanConnect". The City\u2019s pages I read call the site and the app Van311.',
    'Whether Thanksgiving is a holiday under the by-law. It is not named; the app counts it under the clause for days fixed by Parliament or the Legislature.',
    'Any requirement that a tenant complain to a landlord in writing. The Residential Tenancy Branch page says to contact the landlord and does not say how.',
  ],
};
