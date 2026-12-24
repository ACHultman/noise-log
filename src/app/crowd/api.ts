import { VANCOUVER_LOCAL_AREAS } from '../../core/contribution.ts';
import { parseCellsDocument, type CellsDocument } from '../../core/crowd/aggregate.ts';
import {
  MONTH_PATTERN,
  type AreaName,
  type Deletion,
  type Submission,
} from '../../core/crowd/record.ts';

/**
 * The only code in the app that can talk to the crowd backend. It is reached
 * only in a build made with a backend origin, which the released build is not.
 *
 * Four requests exist. Two send: a submission and a deletion, each a JSON
 * body in the shape src/core/crowd/record.ts defines and nothing more. No
 * cookies, no credentials, no referrer, no query strings, no custom headers.
 */

export interface Status {
  accepting: boolean;
  pilotAreas: AreaName[];
  openMonths: string[];
}

export class ApiError extends Error {
  override name = 'ApiError';
  constructor(
    /** The backend's one-word reason, or "network" or "bad-response". */
    readonly code: string,
    readonly status = 0,
  ) {
    super(code);
  }
}

export interface Api {
  status(): Promise<Status>;
  cells(): Promise<CellsDocument>;
  submit(submission: Submission): Promise<{ accepted: number; duplicates: number }>;
  remove(deletion: Deletion): Promise<number>;
}

const isObject = (v: unknown): v is Record<string, unknown> =>
  typeof v === 'object' && v !== null && !Array.isArray(v);

export function createApi(origin: string, fetchImpl: typeof fetch = fetch): Api {
  const call = async (path: string, body?: unknown): Promise<unknown> => {
    // Named, not inline, so the same file also type-checks against the Workers runtime's fetch in the backend tests.
    const options = {
      method: body === undefined ? 'GET' : 'POST',
      ...(body === undefined
        ? {}
        : { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }),
      mode: 'cors' as const,
      credentials: 'omit' as const,
      cache: 'no-store' as const,
      redirect: 'error' as const,
      referrerPolicy: 'no-referrer' as const,
    };
    let response: Response;
    try {
      response = await fetchImpl(`${origin}${path}`, options);
    } catch {
      throw new ApiError('network');
    }
    let parsed: unknown;
    try {
      parsed = await response.json();
    } catch {
      throw new ApiError('bad-response', response.status);
    }
    if (!response.ok) {
      const code = isObject(parsed) && typeof parsed['error'] === 'string' ? parsed['error'] : '';
      throw new ApiError(/^[a-z-]{1,40}$/.test(code) ? code : 'bad-response', response.status);
    }
    return parsed;
  };
  const whole = (v: unknown): v is number => typeof v === 'number' && Number.isInteger(v) && v >= 0;
  return {
    async status() {
      const v = await call('/v1/status');
      if (!isObject(v)) throw new ApiError('bad-response');
      const { accepting, pilotAreas, openMonths } = v;
      if (
        typeof accepting !== 'boolean' ||
        !Array.isArray(pilotAreas) ||
        !Array.isArray(openMonths) ||
        !openMonths.every((m) => typeof m === 'string' && MONTH_PATTERN.test(m))
      )
        throw new ApiError('bad-response');
      return {
        accepting,
        pilotAreas: VANCOUVER_LOCAL_AREAS.filter((a) => (pilotAreas as unknown[]).includes(a)),
        openMonths: openMonths as string[],
      };
    },
    async cells() {
      const document = parseCellsDocument(await call('/v1/cells'), VANCOUVER_LOCAL_AREAS);
      // A backend never serves invented figures; a document that says it does is not believed.
      if (document === null || document.synthetic) throw new ApiError('bad-response');
      return document;
    },
    async submit(submission) {
      const v = await call('/v1/contributions', submission);
      if (!isObject(v) || !whole(v['accepted']) || !whole(v['duplicates']))
        throw new ApiError('bad-response');
      return { accepted: v['accepted'], duplicates: v['duplicates'] };
    },
    async remove(deletion) {
      const v = await call('/v1/delete', deletion);
      if (!isObject(v) || !whole(v['deleted'])) throw new ApiError('bad-response');
      return v['deleted'];
    },
  };
}
