import { expect, test } from 'vitest';
import { hash, matchesChallenge, newSecret } from '../../src/auth/secrets.ts';

test('the challenge of RFC 7636, appendix B, accepts its verifier and no other', () => {
  const challenge = 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM';
  expect(matchesChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXk', challenge)).toBe(true);
  expect(matchesChallenge('dBjftJeZ4CVP-mB92K27uhbUJU1p1r_wW1gFWFOEjXl', challenge)).toBe(false);
  expect(matchesChallenge('', '')).toBe(false);
});

// The one-block example that NIST publishes for SHA-256 (FIPS 180-4).
test('secrets are stored as SHA-256', () => {
  expect(hash('abc').toString('hex')).toBe(
    'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad',
  );
});

test('secrets have 256 bits and differ', () => {
  expect(Buffer.from(newSecret(), 'base64url')).toHaveLength(32);
  expect(newSecret()).not.toBe(newSecret());
});
