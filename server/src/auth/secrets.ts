import { createHash, randomBytes, timingSafeEqual } from 'node:crypto';

/** 256 random bits as 43 URL-safe characters. */
export const newSecret = (): string => randomBytes(32).toString('base64url');

/** What the database keeps of a secret. No salt or stretching: the input is 256 random bits. */
export const hash = (secret: string): Buffer => createHash('sha256').update(secret).digest();

/** Whether the verifier belongs to an S256 challenge (RFC 7636, section 4.6). */
export function matchesChallenge(verifier: string, challenge: string): boolean {
  const expected = Buffer.from(challenge, 'base64url');
  return expected.length === 32 && timingSafeEqual(hash(verifier), expected);
}
