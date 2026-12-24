declare const __CROWD_ORIGIN__: string;
declare const __CROWD_CONTACT__: string;

/** Set when the app is built, by vite.config.ts. Both are empty in the released build. */
export const CROWD_ORIGIN: string = __CROWD_ORIGIN__;
export const CROWD_CONTACT: string = __CROWD_CONTACT__;

export const PROPOSAL_URL =
  'https://github.com/ACHultman/noise-log/blob/main/docs/crowd-map-proposal.md';
export const POLICY_URL =
  'https://github.com/ACHultman/noise-log/blob/main/docs/crowd-map-privacy-policy.md';
