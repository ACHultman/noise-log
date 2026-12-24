import { RECORDING_NOTES, TRIBUNAL_RULES } from './recording.ts';
import type { Jurisdiction } from './types.ts';
import { vancouver } from './vancouver.ts';

/** Every place the app has rules for. Adding one is adding a file and a line here. */
export const JURISDICTIONS: readonly Jurisdiction[] = [vancouver];

export const DEFAULT_JURISDICTION = vancouver;

export function getJurisdiction(id: string): Jurisdiction {
  return JURISDICTIONS.find((j) => j.id === id) ?? DEFAULT_JURISDICTION;
}

export { RECORDING_NOTES, TRIBUNAL_RULES as TRIBUNAL_NOTES };
