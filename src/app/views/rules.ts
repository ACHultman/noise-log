import { describeSchedule } from '../../core/report.ts';
import { RECORDING_NOTES, TRIBUNAL_NOTES, getJurisdiction } from '../../core/rules/index.ts';
import type { Rule, Topic } from '../../core/rules/types.ts';
import { getSettings } from '../db.ts';
import { h } from '../dom.ts';
import type { Cleanup } from '../main.ts';

const TOPIC_HEADING: Record<Topic, string> = {
  'quiet-hours': 'Night hours',
  construction: 'Construction',
  general: 'Noise in general',
  levels: 'Decibel limits',
  measurement: 'How the city measures',
  complaint: 'Making a complaint to the city',
  strata: 'If you live in a strata',
  tenancy: 'If you rent',
  recording: 'Recording sound in your home',
};

export function ruleCard(rule: Rule): HTMLElement {
  const s = rule.source;
  return h(
    'div',
    { class: 'card', id: `rule-${rule.id}` },
    h('h3', {}, rule.heading),
    h('p', {}, rule.summary),
    h('blockquote', {}, rule.quote),
    h(
      'p',
      { class: 'source' },
      `${s.title}, ${s.section}. `,
      h('a', { href: s.url, rel: 'noopener noreferrer', target: '_blank' }, 'Open the source'),
      `. Read ${s.readOn}${s.currentTo === null ? '' : `; it describes itself as ${s.currentTo}`}.`,
    ),
  );
}

export async function rulesView(main: HTMLElement): Promise<Cleanup | undefined> {
  const settings = await getSettings();
  const j = getJurisdiction(settings.profile.jurisdiction);
  main.append(
    h('h1', {}, `Rules: ${j.name}`),
    h(
      'p',
      {},
      'This is information, not legal advice. Each rule below is quoted from the source named under it, on the date given. Rules change; open the source before you rely on one.',
    ),
    h(
      'div',
      { class: 'card' },
      h('h2', {}, 'The hours this app counts with'),
      h('p', {}, h('strong', {}, 'Night hours. '), describeSchedule(j.quietHours), '.'),
      h(
        'p',
        {},
        h('strong', {}, 'Construction noise permitted. '),
        describeSchedule(j.constructionHours),
        '.',
      ),
      h(
        'p',
        { class: 'small muted' },
        'A report counts how many entries fall in these hours. Whether a by-law was broken is for the city to decide.',
      ),
    ),
  );
  const topics = [...new Set(j.rules.map((r) => r.topic))];
  for (const topic of topics) {
    main.append(
      h('h2', {}, TOPIC_HEADING[topic]),
      ...j.rules.filter((r) => r.topic === topic).map(ruleCard),
    );
  }
  main.append(
    h('h2', {}, 'What tribunals have made of logs, recordings and phone readings'),
    h(
      'p',
      { class: 'small muted' },
      'Decisions of the BC Civil Resolution Tribunal in strata noise disputes. One decision does not bind the next. They are here because they show what this kind of record is worth and what it is not.',
    ),
    ...TRIBUNAL_NOTES.map(ruleCard),
    h('h2', {}, TOPIC_HEADING.recording),
    h(
      'p',
      {},
      'This app keeps no audio unless you choose to keep a clip. A clip can contain other people\u2019s voices. The law on that is not settled, and the plain statements below are as far as the sources go.',
    ),
    ...RECORDING_NOTES.rules.map(ruleCard),
    h('h3', {}, 'What is not settled'),
    h('ul', {}, ...RECORDING_NOTES.uncertain.map((u) => h('li', {}, u))),
    h('h3', {}, 'What this app will not help with'),
    h('ul', {}, ...RECORDING_NOTES.wont.map((u) => h('li', {}, u))),
  );
  if (j.notVerified.length > 0) {
    main.append(
      h('h2', {}, 'Looked for and not confirmed'),
      h('ul', {}, ...j.notVerified.map((n) => h('li', {}, n))),
    );
  }
  return undefined;
}
