/** Local rules as data. One file per place; this is the shape they share. */

export interface Source {
  /** The document, as it titles itself. */
  title: string;
  /** Section, rule or page within it. */
  section: string;
  url: string;
  /** The day I read it, YYYY-MM-DD. */
  readOn: string;
  /** Where the text was actually read, if not at `url` itself: a mirror, an archive snapshot. */
  readVia?: string;
  /** The "current to" or consolidation date the document shows, in its own words. Null if it shows none. */
  currentTo: string | null;
}

export const TOPICS = [
  'quiet-hours',
  'construction',
  'general',
  'levels',
  'measurement',
  'complaint',
  'strata',
  'tenancy',
  'recording',
] as const;
export type Topic = (typeof TOPICS)[number];

export interface Rule {
  id: string;
  topic: Topic;
  heading: string;
  /** What it says, in plain words. Must be supported by the quote. */
  summary: string;
  /** The words of the source, verbatim. */
  quote: string;
  source: Source;
}

export type DayKind = 'weekday' | 'saturday' | 'sunday-holiday';

/** Minutes after local midnight, start inclusive, end exclusive. 0..1440, no wrapping. */
export interface TimeWindow {
  start: number;
  end: number;
}

export interface Schedule {
  /** The rule this schedule is taken from. */
  ruleId: string;
  label: string;
  windows: Record<DayKind, TimeWindow[]>;
}

export interface Holiday {
  /** YYYY-MM-DD */
  date: string;
  name: string;
}

export interface Jurisdiction {
  id: string;
  name: string;
  /** Hours the by-law treats as night. Shown on reports and used to count incidents. */
  quietHours: Schedule;
  /** Hours in which construction noise is permitted. */
  constructionHours: Schedule;
  /** Which rule defines "holiday" for the schedules above, and the dates it yields. */
  holidays: { ruleId: string; forYear: (year: number) => Holiday[] };
  rules: Rule[];
  /** Things I looked for and could not confirm from a primary source. Shown to the user as such. */
  notVerified: string[];
}
