import type { Rule, Source } from './types.ts';

/**
 * Canadian and BC law on recording sound, and what BC tribunals have said
 * about logs, recordings and phone readings as evidence. Every quote was read
 * on the date given. docs/recording-law.md has the longer account.
 */

const READ = '2026-12-24';
const JUSTICE_XML =
  "the Department of Justice's XML edition of the Act (github.com/justicecanada/laws-lois-xml), because the Justice Laws website refused automated access";

const criminalCode = (section: string): Source => ({
  title: 'Criminal Code, R.S.C. 1985, c. C-46',
  section,
  url: 'https://laws-lois.justice.gc.ca/eng/acts/C-46/section-184.html',
  readOn: READ,
  readVia: JUSTICE_XML,
  currentTo: 'current to 2026-07-21, last amended 2026-07-18 (the XML file\u2019s own dates)',
});

const crt = (title: string, paragraph: string, url: string): Source => ({
  title,
  section: paragraph,
  url,
  readOn: READ,
  currentTo: null,
});

export const RECORDING_RULES: Rule[] = [
  {
    id: 'cc-184',
    topic: 'recording',
    heading: 'The offence is intercepting a private communication',
    summary:
      'It is a crime to knowingly record a private communication with a device. A phone is a device, and "intercept" includes "record".',
    quote:
      'Every person who, by means of any electro-magnetic, acoustic, mechanical or other device, knowingly intercepts a private communication is guilty of',
    source: criminalCode('s. 184(1); "intercept" is defined in s. 183'),
  },
  {
    id: 'cc-183-private-communication',
    topic: 'recording',
    heading: 'What a private communication is',
    summary:
      'An oral communication made where the speaker can reasonably expect that nobody but the intended listener will intercept it. Drilling, footsteps and music are not, on these words, oral communications. A conversation next door can be.',
    quote:
      'private communication means any oral communication, or any telecommunication, that is made by an originator who is in Canada or is intended by the originator to be received by a person who is in Canada and that is made under circumstances in which it is reasonable for the originator to expect that it will not be intercepted by any person other than the person intended by the originator to receive it',
    source: criminalCode('s. 183'),
  },
  {
    id: 'cc-184-consent',
    topic: 'recording',
    heading: 'The consent exception needs a party to the conversation',
    summary:
      'Recording is not an offence where the speaker or the intended listener consents. That covers recording your own conversations. It does not cover a conversation between other people that you overhear.',
    quote:
      'a person who has the consent to intercept, express or implied, of the originator of the private communication or of the person intended by the originator thereof to receive it',
    source: criminalCode('s. 184(2)(a)'),
  },
  {
    id: 'bc-privacy-act-1',
    topic: 'recording',
    heading: 'BC has a privacy tort that names eavesdropping',
    summary:
      'A person can be sued in BC Supreme Court for wilfully violating another\u2019s privacy without a claim of right. What counts depends on what is reasonable in the circumstances, having regard to the lawful interests of others.',
    quote:
      'Without limiting subsections (1) to (3), privacy may be violated by eavesdropping or surveillance, whether or not accomplished by trespass.',
    source: {
      title: 'Privacy Act, R.S.B.C. 1996, c. 373',
      section: 's. 1(4)',
      url: 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/96373_01',
      readOn: READ,
      currentTo: 'current to December 15, 2026',
    },
  },
  {
    id: 'bc-pipa-3',
    topic: 'recording',
    heading: 'Privacy legislation for organisations does not cover personal records',
    summary:
      'BC\u2019s Personal Information Protection Act does not apply to what an individual collects for personal or domestic purposes and no other. That does not make a recording lawful: the Criminal Code and the Privacy Act still apply. A landlord or strata that receives a clip is an organisation under the Act.',
    quote:
      'the collection, use or disclosure of personal information, if the collection, use or disclosure is for the personal or domestic purposes of the individual who is collecting, using or disclosing the personal information and for no other purpose',
    source: {
      title: 'Personal Information Protection Act, S.B.C. 2003, c. 63',
      section: 's. 3(2)(a)',
      url: 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/03063_01',
      readOn: READ,
      currentTo: 'current to December 15, 2026',
    },
  },
  {
    id: 'rtb-rule-3-10-1',
    topic: 'recording',
    heading: 'What the Residential Tenancy Branch wants with a recording',
    summary:
      'Audio is accepted as digital evidence if each file comes with a description, the time code of the key point and a statement of why it matters, and the other side can play it.',
    quote: 'a time code for the key point in each audio or video recording',
    source: {
      title: 'Residential Tenancy Branch Rules of Procedure',
      section: 'Rule 3.10.1',
      url: 'https://www2.gov.bc.ca/assets/gov/housing-and-tenancy/residential-tenancies/rules-of-procedure/rop-2026-12-01.pdf',
      readOn: READ,
      currentTo: 'in effect from December 1, 2026',
    },
  },
  {
    id: 'rtb-pg42-audio',
    topic: 'recording',
    heading: 'A recording that breaks privacy law may be ignored',
    summary:
      'The Branch\u2019s guideline on digital evidence says so in terms, and says recordings with gaps get less weight. It was written with recorded conversations in mind.',
    quote:
      'Audio recordings that violate privacy laws 11 or that are obtained illegally may not be considered.',
    source: {
      title: 'Residential Tenancy Policy Guideline 42: Digital Evidence',
      section: 'section H, Audio Recordings (the "11" is a footnote mark)',
      url: 'https://www2.gov.bc.ca/assets/gov/housing-and-tenancy/residential-tenancies/policy-guidelines/gl42.pdf',
      readOn: READ,
      currentTo: 'dated September 2025',
    },
  },
];

export const TRIBUNAL_RULES: Rule[] = [
  {
    id: 'crt-abbrusci-objective',
    topic: 'recording',
    heading: 'The test is whether an ordinary person would find it intolerable',
    summary:
      'Saying the noise bothers you is not enough. Something outside your own account has to show it.',
    quote:
      'It is well-established that subjective noise complaints alone are insufficient to prove unreasonable noise. Instead, people complaining about noise must prove with objective evidence that the noise is intolerable to an ordinary person.',
    source: crt(
      'Abbrusci v. The Owners, Strata Plan BCS 2287, 2024 BCCRT 1038',
      'para. 24',
      'https://decisions.civilresolutionbc.ca/crt/sd/en/526819/1/document.do',
    ),
  },
  {
    id: 'crt-abbrusci-uncalibrated',
    topic: 'recording',
    heading: 'An uncalibrated decibel app got no weight',
    summary:
      'The readings showed 40 to 45 dB for a background the tribunal member could not hear. This is the reason this app does not show decibels of sound pressure.',
    quote:
      'So, without evidence that the decibel app used by the downstairs owners was properly calibrated, I put no weight on the readings.',
    source: crt(
      'Abbrusci v. The Owners, Strata Plan BCS 2287, 2024 BCCRT 1038',
      'para. 26',
      'https://decisions.civilresolutionbc.ca/crt/sd/en/526819/1/document.do',
    ),
  },
  {
    id: 'crt-abbrusci-recordings',
    topic: 'recording',
    heading: 'A recording does not show how loud it was',
    summary:
      'A clip shows that a sound happened and what kind it was. Loudness on playback is the listener\u2019s volume setting.',
    quote:
      'This is because it is difficult to determine how loud noise from a video is, especially with no audible background noise, as was the case here.',
    source: crt(
      'Abbrusci v. The Owners, Strata Plan BCS 2287, 2024 BCCRT 1038',
      'para. 25',
      'https://decisions.civilresolutionbc.ca/crt/sd/en/526819/1/document.do',
    ),
  },
  {
    id: 'crt-tran-log',
    topic: 'recording',
    heading: 'A log with times, kinds and durations was accepted as reliable',
    summary: 'Here the log, with witnesses and recordings beside it, carried the case.',
    quote:
      'Each entry describes the time, type of noise (such as stomping or something dropping) and the duration of the noise.',
    source: crt(
      'Tran v. The Owners, Strata Plan VIS 6828, 2021 BCCRT 28',
      'para. 61',
      'https://decisions.civilresolutionbc.ca/crt/sd/en/491145/1/document.do',
    ),
  },
  {
    id: 'crt-tran-no-threshold',
    topic: 'recording',
    heading: 'No decibel figure is required',
    summary:
      'The tribunal decides on all the facts: what the noise is, how bad, how long, how often and at what hour.',
    quote:
      'It is not necessary that noise reach a particular decibel range in order for it to be considered unreasonable.',
    source: crt(
      'Tran v. The Owners, Strata Plan VIS 6828, 2021 BCCRT 28',
      'para. 57',
      'https://decisions.civilresolutionbc.ca/crt/sd/en/491145/1/document.do',
    ),
  },
  {
    id: 'crt-selvendran-context',
    topic: 'recording',
    heading: 'A reading with no time or place got little weight',
    summary:
      'Every entry in this log carries its time and the room it was taken in for this reason.',
    quote:
      'I note there is no indication of the time of day or location of the readings, so I put little weight on them.',
    source: crt(
      'Selvendran v. The Owners, Strata Plan NW 2777, 2025 BCCRT 877',
      'para. 18',
      'https://decisions.civilresolutionbc.ca/crt/sd/en/527965/1/document.do',
    ),
  },
];

export const RECORDING_NOTES = {
  rules: RECORDING_RULES,
  uncertain: [
    'Whether a neighbour\u2019s speech that carries through a wall is a "private communication". It turns on whether the speaker could reasonably expect not to be recorded, which depends on the building and on how loudly they spoke. I found no appeal court decision on it.',
    'How "knowingly" applies when you record a noise and voices happen to be in it.',
    'Whether a short clip with muffled voices in it could support a claim under the Privacy Act. The one neighbour case I read, Wasserman v. Hall, 2009 BCSC 1318, was about a video camera running for months, and the court found that a violation.',
    'Whether giving a clip to a landlord or strata council is still a "personal or domestic" purpose.',
    'How Residential Tenancy Branch arbitrators treat short clips of noise. I read the rules and the guideline, not decisions.',
  ],
  wont: [
    'Record in the background, on a timer or with the screen off. The microphone is on only while the app is open and the banner at the top says so.',
    'Record for long. A clip is one per entry, 30 seconds at most, and you have to ask for it.',
    'Transcribe speech, pick out voices or identify anyone.',
    'Send a clip anywhere. Clips stay on the device until you export them yourself.',
  ],
} as const;
