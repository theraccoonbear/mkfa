import { expect, test } from 'vitest';
import { isGoogleMaps, readSharedPlace } from '../src/saved-places/index.ts';

// Wrigley Field is Google's own example of an address; everything else is made up. What Google Maps
// really shares is not documented, and is to be seen on a phone (#218).
const SHORT = 'https://maps.app.goo.gl/AbCdEf123456?g_st=ac';
const FIELD =
  'https://www.google.com/maps/place/Wrigley+Field/data=!4m2!3m1!1s0x880fd3b2e59adf21:0x1cea3ee176ddd646';

test.each([
  ['name, phone number and link', `Example Bakery\n(608) 555-0100\n${SHORT}`, 'Example Bakery'],
  ['a name and an address', `Example Bakery\n1 Main St, Madison\n\n${SHORT}`, 'Example Bakery'],
  ['one line', `Example Bakery - ${SHORT}`, 'Example Bakery'],
  ['the link first', `${SHORT}\r\nExample Bakery\r\n`, 'Example Bakery'],
  ['the phone number first', `+1 608-555-0100\nExample Bakery\n${SHORT}`, 'Example Bakery'],
  ['a name that begins with a number', `3 Example Lakes\n${SHORT}`, '3 Example Lakes'],
  [
    'another alphabet',
    `\u{4f8b}\u{306e}\u{30d1}\u{30f3}\u{5c4b}\n${SHORT}`,
    '\u{4f8b}\u{306e}\u{30d1}\u{30f3}\u{5c4b}',
  ],
])('%s: the name is found, and no position is made up', (_, text, name) => {
  expect(readSharedPlace(text)).toEqual({ name });
});

test.each([SHORT, `43.0747, -89.3841\n${SHORT}`, '', '\0', 'https://'])(
  'without a name there is none: %j',
  (text) => {
    expect(readSharedPlace(text)).toEqual({});
  },
);

test('a full address says the name and both ids', () => {
  expect(readSharedPlace(`Look at this\n${FIELD}`)).toEqual({
    name: 'Wrigley Field',
    cellId: '880fd3b2e59adf21',
    cid: '1cea3ee176ddd646',
  });
});

test('the address of a dropped pin is its position', () => {
  const text = 'Dropped pin\nhttps://maps.google.com/?q=43.418,-89.745';
  expect(readSharedPlace(text)).toEqual({
    name: 'Dropped pin',
    position: { lat: 43.418, lon: -89.745 },
  });
});

test('long and broken text does not throw', () => {
  expect(readSharedPlace('x'.repeat(1e6)).name).toHaveLength(300);
  expect(readSharedPlace('\u{d800}%zz https://www.google.com/maps/place/%zz').name).toBe('%zz');
});

// The same as in SharedLinkTest.kt, which decides on the phone what is stored.
test.each([
  [SHORT, true],
  ['https://goo.gl/maps/AbC', true],
  ['https://maps.google.com/?cid=1', true],
  ['https://www.google.co.uk/maps/place/X', true],
  ['HTTPS://WWW.GOOGLE.COM/maps?q=x', true],
  ['https://www.google.com/search?q=maps', false],
  ['https://www.google.com/mapsx', false],
  ['https://goo.gl/other', false],
  ['https://maps.app.goo.gl.example.org/x', false],
  ['https://example.org/https://maps.app.goo.gl/x', false],
])('whether it is an address of Google Maps: %s', (address, expected) => {
  expect(isGoogleMaps(address)).toBe(expected);
});
