/**
 * The handles that let a contributor delete what they sent without an account.
 *
 * The device makes one 32-byte secret and keeps it. It never leaves. For each
 * month the device derives a pseudonym from the secret with HMAC-SHA-256 and
 * sends that. The backend stores only the SHA-256 of the pseudonym.
 *
 *   - Rows from one device in one month share a stored hash, so contributors
 *     can be counted and one device cannot be counted twice.
 *   - Rows from one device in two months do not: without the secret, nothing
 *     connects them. A copy of the database is at most a month of any one
 *     device's records.
 *   - To delete, the device derives the month's pseudonym again and sends it.
 *     Knowing it is the proof. Lose the secret and the rows cannot be picked
 *     out by anyone; they go when the retention period ends.
 *
 * Uses only Web Crypto, which browsers, Node and Workers all have.
 */

const encoder = new TextEncoder();

export function toBase64Url(bytes: Uint8Array): string {
  let binary = '';
  for (const b of bytes) binary += String.fromCharCode(b);
  return btoa(binary).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromBase64Url(text: string): Uint8Array<ArrayBuffer> {
  const binary = atob(text.replace(/-/g, '+').replace(/_/g, '/'));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
}

export function toHex(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

/** A new device secret: 32 random bytes, base64url. */
export function newSecret(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(32)));
}

/** A new record handle: 16 random bytes, base64url. */
export function newRid(): string {
  return toBase64Url(crypto.getRandomValues(new Uint8Array(16)));
}

export async function hmacSha256(
  key: Uint8Array<ArrayBuffer>,
  message: string,
): Promise<Uint8Array> {
  const k = await crypto.subtle.importKey('raw', key, { name: 'HMAC', hash: 'SHA-256' }, false, [
    'sign',
  ]);
  return new Uint8Array(await crypto.subtle.sign('HMAC', k, encoder.encode(message)));
}

/** The pseudonym a device uses for one month. */
export async function monthPseudonym(secret: string, month: string): Promise<string> {
  return toBase64Url(
    await hmacSha256(fromBase64Url(secret), `noise-log-crowd/v1/pseudonym/${month}`),
  );
}

/** What the backend stores in place of a pseudonym or a record handle. */
export async function storedHash(handle: string): Promise<string> {
  return toHex(new Uint8Array(await crypto.subtle.digest('SHA-256', fromBase64Url(handle))));
}
