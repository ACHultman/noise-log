import { toContribution, type Area } from '../../core/contribution.ts';
import type { Baseline, Calibration, Incident } from '../../core/model.ts';
import { monthPseudonym, newRid, newSecret } from '../../core/crowd/pseudonym.ts';
import {
  CROWD_VERSION,
  DELETION_FORMAT,
  LIMITS,
  SUBMISSION_FORMAT,
  expiryDay,
  reduce,
  vancouverDay,
  type AreaName,
  type CrowdRecord,
  type Deletion,
  type Reduced,
  type Submission,
} from '../../core/crowd/record.ts';

/**
 * The bookkeeping behind the sharing screen, with no screen and no network in
 * it: which entries could be sent, what exactly would be sent for them, what
 * has been sent, and what to ask for when deleting.
 */

/** One record this device has sent, as remembered here. Only `rid` and `record` ever left. */
export interface SharedRecord {
  rid: string;
  /** The entry it came from. Kept here so the entry is not offered twice; never sent. */
  incidentId: string;
  month: string;
  area: AreaName;
  record: Omit<CrowdRecord, 'rid'>;
}

export interface CrowdState {
  version: 1;
  /** The version of the consent text that was agreed to. */
  consent: number;
  /** The secret the monthly pseudonyms come from. Never sent. */
  secret: string;
  shared: SharedRecord[];
}

export const newState = (consent: number): CrowdState => ({
  version: 1,
  consent,
  secret: newSecret(),
  shared: [],
});

export function readState(value: unknown): CrowdState | null {
  if (typeof value !== 'object' || value === null) return null;
  const v = value as Partial<CrowdState>;
  if (v.version !== 1 || typeof v.secret !== 'string' || !Array.isArray(v.shared)) return null;
  if (typeof v.consent !== 'number') return null;
  return v as CrowdState;
}

export type Unavailable = 'already-sent' | 'month-closed' | 'other-area' | 'month-full';

export interface Candidate {
  incident: Incident;
  reduced: Reduced;
  /** Why it cannot be sent now, or null if it can. */
  unavailable: Unavailable | null;
}

/** Every entry, with what it would be cut down to and whether it can be sent for this area now. */
export function candidates(
  incidents: readonly Incident[],
  baselines: readonly Baseline[],
  calibration: Calibration | null,
  state: CrowdState,
  area: AreaName,
  openMonths: readonly string[],
): Candidate[] {
  const where: Area = { scheme: 'vancouver-local-area', id: area };
  const sent = new Set(state.shared.map((s) => s.incidentId));
  return incidents.map((incident) => {
    const reduced = reduce(toContribution(incident, baselines, calibration, where));
    const sameMonth = state.shared.filter((s) => s.month === reduced.month);
    const unavailable: Unavailable | null = sent.has(incident.id)
      ? 'already-sent'
      : !openMonths.includes(reduced.month)
        ? 'month-closed'
        : sameMonth.some((s) => s.area !== area)
          ? 'other-area'
          : sameMonth.length >= LIMITS.perMonth
            ? 'month-full'
            : null;
    return { incident, reduced, unavailable };
  });
}

export interface Planned {
  submission: Submission;
  /** What to remember once the backend has accepted it. */
  remember: SharedRecord[];
}

/**
 * The requests that would send the chosen entries: one per month, each at
 * most a batch long. The order of records inside a request is shuffled, so it
 * says nothing about the order of the log.
 */
export async function plan(
  state: CrowdState,
  area: AreaName,
  chosen: readonly Candidate[],
): Promise<Planned[]> {
  const byMonth = new Map<string, Candidate[]>();
  for (const c of chosen) {
    if (c.unavailable !== null) continue;
    const list = byMonth.get(c.reduced.month);
    if (list === undefined) byMonth.set(c.reduced.month, [c]);
    else list.push(c);
  }
  const out: Planned[] = [];
  for (const [month, list] of byMonth) {
    const pseudonym = await monthPseudonym(state.secret, month);
    const remember = list.map((c): SharedRecord => {
      const { dayType, dayPart, category, length, measured } = c.reduced;
      return {
        rid: newRid(),
        incidentId: c.incident.id,
        month,
        area,
        record: { dayType, dayPart, category, length, measured },
      };
    });
    remember.sort((a, b) => a.rid.localeCompare(b.rid));
    for (let i = 0; i < remember.length; i += LIMITS.batch) {
      const part = remember.slice(i, i + LIMITS.batch);
      out.push({
        submission: {
          format: SUBMISSION_FORMAT,
          version: CROWD_VERSION,
          month,
          area,
          pseudonym,
          records: part.map((r) => ({ rid: r.rid, ...r.record })),
        },
        remember: part,
      });
    }
  }
  return out;
}

/** True once the backend has, by its own schedule, deleted a month's records. */
export const expired = (month: string, now: Date): boolean => expiryDay(month) <= vancouverDay(now);

/**
 * The requests that would delete the given records, or everything if none
 * are named. Records the backend has already expired need no request.
 */
export async function deletionsFor(
  state: CrowdState,
  now: Date,
  only?: readonly SharedRecord[],
): Promise<Deletion[]> {
  const months = new Map<string, string[]>();
  for (const s of only ?? state.shared) {
    if (expired(s.month, now)) continue;
    const list = months.get(s.month);
    if (list === undefined) months.set(s.month, [s.rid]);
    else list.push(s.rid);
  }
  const items = await Promise.all(
    [...months].map(async ([month, rids]) => ({
      pseudonym: await monthPseudonym(state.secret, month),
      // Leaving, everything under the pseudonym goes, including anything this list has lost track of.
      ...(only === undefined ? {} : { rids }),
    })),
  );
  const out: Deletion[] = [];
  for (let i = 0; i < items.length; i += LIMITS.deletionItems)
    out.push({
      format: DELETION_FORMAT,
      version: CROWD_VERSION,
      items: items.slice(i, i + LIMITS.deletionItems),
    });
  return out;
}
