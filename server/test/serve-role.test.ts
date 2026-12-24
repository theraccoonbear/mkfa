import { createHash, createHmac } from 'node:crypto';
import { expect, test } from 'vitest';
import { scramVerifier } from '../src/serve-role.ts';

// The example exchange of RFC 7677, section 3: password "pencil", 4096 iterations.
const SALT = 'W22ZaJ0SNY7soEsUEjb6gQ==';
const NONCE = 'rOprNGfwEbeRWgbNEkqO%hvYDpWUa2RaTCAfuxFIlj)hNlF$k0';
const EXCHANGE = `n=user,r=rOprNGfwEbeRWgbNEkqO,r=${NONCE},s=${SALT},i=4096,c=biws,r=${NONCE}`;
const CLIENT_PROOF = 'dHzbZapWIk4jUhN+Ute9ytag9zjfMHgsqmmiz7AndVQ=';
const SERVER_SIGNATURE = '6rriTRBi23WpRR/wtup+mMhUZUn/dB5nLTJRsjl95G4=';

test('the verifier accepts the client and answers as the server of RFC 7677', () => {
  const verifier = scramVerifier('pencil', Buffer.from(SALT, 'base64'));
  const [, salt, stored = '', server = ''] =
    /^SCRAM-SHA-256\$4096:([^$]+)\$([^:]+):(.+)$/.exec(verifier) ?? [];
  expect(salt).toBe(SALT);

  const sign = (key: string) =>
    createHmac('sha256', Buffer.from(key, 'base64')).update(EXCHANGE).digest();
  expect(sign(server).toString('base64')).toBe(SERVER_SIGNATURE);

  const signature = sign(stored);
  const clientKey = Buffer.from(CLIENT_PROOF, 'base64').map(
    (byte, i) => byte ^ (signature[i] ?? 0),
  );
  expect(createHash('sha256').update(clientKey).digest('base64')).toBe(stored);
});

test('every verifier has its own salt', () => {
  expect(scramVerifier('pencil')).not.toBe(scramVerifier('pencil'));
});
