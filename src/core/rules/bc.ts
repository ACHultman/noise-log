import type { Rule, Source } from './types.ts';

/** British Columbia rules that apply in any BC municipality: strata and residential tenancy. */

const READ = '2026-12-24';
const BCLAWS = 'current to December 15, 2026';

const spa = (section: string, url: string): Source => ({
  title: 'Strata Property Act, S.B.C. 1998, c. 43',
  section,
  url,
  readOn: READ,
  currentTo: BCLAWS,
});

export const BC_RULES: Rule[] = [
  {
    id: 'bc-strata-bylaw-3',
    topic: 'strata',
    heading: 'The standard strata bylaw on noise',
    summary:
      'Unless your strata has replaced it, this bylaw applies to owners, tenants, occupants and visitors. Your strata\u2019s own registered bylaws may add quiet hours; read those too.',
    quote:
      'An owner, tenant, occupant or visitor must not use a strata lot, the common property or common assets in a way that (a) causes a nuisance or hazard to another person, (b) causes unreasonable noise, (c) unreasonably interferes with the rights of other persons to use and enjoy the common property, common assets or another strata lot',
    source: spa(
      'Schedule of Standard Bylaws, s. 3(1)',
      'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/98043_18',
    ),
  },
  {
    id: 'bc-strata-135',
    topic: 'strata',
    heading: 'How a strata must handle a complaint',
    summary:
      'A strata council acts on a complaint. Before it can fine anyone it must give them the particulars in writing and a chance to answer. A dated log is what gives a complaint particulars.',
    quote:
      'given the owner or tenant the particulars of the complaint, in writing, and a reasonable opportunity to answer the complaint, including a hearing if requested by the owner or tenant',
    source: spa(
      's. 135(1)(e)',
      'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/98043_07',
    ),
  },
  {
    id: 'bc-crt-121',
    topic: 'strata',
    heading: 'Where a strata dispute goes',
    summary:
      'The Civil Resolution Tribunal decides strata claims, including claims about the use and enjoyment of a strata lot.',
    quote:
      'the tribunal has jurisdiction over a claim, in respect of the Strata Property Act , concerning one or more of the following: (a) the interpretation or application of the Strata Property Act or a regulation, bylaw or rule under that Act; (b) the common property or common assets of a strata corporation; (c) the use or enjoyment of a strata lot',
    source: {
      title: 'Civil Resolution Tribunal Act, S.B.C. 2012, c. 25',
      section: 's. 121(1)',
      url: 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/12025_01',
      readOn: READ,
      currentTo: BCLAWS,
    },
  },
  {
    id: 'bc-rta-28',
    topic: 'tenancy',
    heading: 'A tenant\u2019s right to quiet enjoyment',
    summary:
      'Every residential tenancy in BC includes it. It is a right against unreasonable disturbance, not against all sound.',
    quote:
      'A tenant is entitled to quiet enjoyment including, but not limited to, rights to the following: (a) reasonable privacy; (b) freedom from unreasonable disturbance',
    source: {
      title: 'Residential Tenancy Act, S.B.C. 2002, c. 78',
      section: 's. 28',
      url: 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/02078_01',
      readOn: READ,
      currentTo: BCLAWS,
    },
  },
  {
    id: 'bc-rtb-gl6-threshold',
    topic: 'tenancy',
    heading: 'What counts as a breach',
    summary:
      'The Residential Tenancy Branch looks for substantial interference that is frequent and ongoing. A one-off does not qualify. A log over weeks is how frequency is shown.',
    quote:
      'Temporary discomfort or inconvenience does not constitute a basis for a breach of the entitlement to quiet enjoyment. Frequent and ongoing interference or unreasonable disturbances may form a basis for a claim of a breach of the entitlement to quiet enjoyment.',
    source: {
      title: 'Residential Tenancy Policy Guideline 6: Entitlement to Quiet Enjoyment',
      section: 'section B',
      url: 'https://www2.gov.bc.ca/assets/gov/housing-and-tenancy/residential-tenancies/policy-guidelines/gl06.pdf',
      readOn: READ,
      currentTo: 'dated August 2016',
    },
  },
  {
    id: 'bc-rtb-gl6-landlord',
    topic: 'tenancy',
    heading: 'The landlord has to know',
    summary:
      'A landlord answers for another tenant\u2019s noise only once aware of it and having failed to act. Tell the landlord in writing, with dates, and keep a copy.',
    quote:
      'A landlord can be held responsible for the actions of other tenants if it can be established that the landlord was aware of a problem and failed to take reasonable steps to correct it.',
    source: {
      title: 'Residential Tenancy Policy Guideline 6: Entitlement to Quiet Enjoyment',
      section: 'section B',
      url: 'https://www2.gov.bc.ca/assets/gov/housing-and-tenancy/residential-tenancies/policy-guidelines/gl06.pdf',
      readOn: READ,
      currentTo: 'dated August 2016',
    },
  },
  {
    id: 'bc-rtb-document',
    topic: 'tenancy',
    heading: 'What the Residential Tenancy Branch says to keep',
    summary:
      'A written record of dates and times, and audio or video of the disturbance. The Branch says to contact the landlord first, and that dispute resolution is available if the problem continues.',
    quote: 'Keeping a written record of the date and times of any disturbances',
    source: {
      title: 'Government of British Columbia, "Peace, quiet and privacy during a tenancy"',
      section: 'section "Quiet enjoyment", list of evidence a tenant should document',
      url: 'https://www2.gov.bc.ca/gov/content/housing-tenancy/residential-tenancies/during-a-tenancy/peace-quiet-privacy',
      readOn: READ,
      currentTo: 'last updated on March 4, 2026',
    },
  },
  {
    id: 'bc-strata-fines',
    topic: 'strata',
    heading: 'The most a strata can fine',
    summary:
      'A strata\u2019s bylaws can set fines up to $200 for each contravention of a bylaw, and for a continuing one, as often as every 7 days.',
    quote:
      '(i) $200 for each contravention of a bylaw, and (ii) $50 for each contravention of a rule',
    source: {
      title: 'Strata Property Regulation, B.C. Reg. 43/2000',
      section: 's. 7.1(1)(a)',
      url: 'https://www.bclaws.gov.bc.ca/civix/document/id/complete/statreg/43_2000',
      readOn: READ,
      currentTo: 'current to December 22, 2026',
    },
  },
];
