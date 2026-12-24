import { AREA_MIN, K } from '../../core/crowd/aggregate.ts';
import { RETENTION_DAYS } from '../../core/crowd/record.ts';

/**
 * The words a person agrees to before anything can be sent. Changing them
 * means bumping CONSENT_VERSION, which asks everyone again. The proposal
 * quotes this text, and a test fails if the two drift apart.
 */
export const CONSENT_VERSION = 1;

export const CONSENT_TITLE = 'Add entries to the shared map';

export const CONSENT: { heading: string; body: string }[] = [
  {
    heading: 'It is optional',
    body: 'The app works the same if you never do this. Nothing has been sent so far.',
  },
  {
    heading: 'What is sent',
    body: 'For each entry you choose: the month, whether it was a weekday or a weekend, the part of the day (night, morning, afternoon or evening), the kind of noise, one of three lengths, and whether it was measured or typed from memory. With them go the local area you pick and a random code made on this device.',
  },
  {
    heading: 'What is never sent',
    body: 'No audio. No notes or anything else you typed. No name, address or location. No date, hour or exact length. No level in decibels. Nothing about your phone.',
  },
  {
    heading: 'You choose each time',
    body: 'Nothing is sent until you tick entries and press Send, and you see the exact records first. There is no setting that sends on its own.',
  },
  {
    heading: 'What the server sees anyway',
    body: 'Sending anything over the internet shows the receiving server your IP address. The server uses it only to limit abuse. It keeps a scrambled form of the network part of the address, with a count of requests, for up to two days, and a count of new contributors from that network until the month ends. It does not store your address with your records. It does not store the time a record arrived, only how many your code sent that day, and that count is deleted within two days. The hosting company, Cloudflare, is in the United States. It carries the connection and keeps its own records of it under its own policy. It can also restore the database to how it was up to 7 days earlier, so anything deleted remains in that history for up to 7 more days.',
  },
  {
    heading: 'What is published',
    body: `Totals for a local area and a month, a week after the month ends. Only when at least ${AREA_MIN} people contributed for that area, and no figure with fewer than ${K} people behind it. The totals are public and free for anyone to reuse.`,
  },
  {
    heading: 'Deleting',
    body: `You can delete any record you sent, or all of them, from this screen. The totals for that month are worked out again without them within a day. The code that proves the records are yours is kept only on this device. If you clear this app\u2019s data or lose the device, you can no longer delete them yourself. Every record is deleted automatically ${RETENTION_DAYS} days after its month ends. From then on that month\u2019s published totals no longer change.`,
  },
  {
    heading: 'Who runs it',
    body: 'Adam Hultman, an individual in Vancouver, not a company. It is a pilot and may be switched off, in which case the records are deleted.',
  },
];

export const CONSENT_AGE = 'I am 19 or older.';
export const CONSENT_BUTTON = 'I agree. Let me choose entries';
