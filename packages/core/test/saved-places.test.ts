import { describe, expect, test } from 'vitest';
import { readRow } from '../src/saved-places/csv.ts';
import {
  draftSavedList,
  MAX_SAVED_LIST_LENGTH,
  MAX_SAVED_LIST_ROWS,
  readSavedAddress,
  readSavedList,
  type SavedList,
} from '../src/saved-places/index.ts';
import { s2CellCentre } from '../src/saved-places/s2.ts';
import { distance } from '../src/index.ts';
import { random as seeded } from './flaky.ts';

// Examples of https://developers.google.com/data-portability/schema-reference/save
// (last updated 2025-03-26, read on 2027-01-01).
const WRIGLEY_FIELD =
  'https://www.google.com/maps/place/Wrigley+Field/data=!4m2!3m1!1s0x880fd3b2e59adf21:0x1cea3ee176ddd646';
const PRODUCT =
  'https://www.google.com/shopping/product/4480287238148825680?prds=epd:3690324106834661571';
const SEARCH =
  'https://www.google.com/search?q=The+Emerald+City&stick=H4sIAAAAAAAAAONgVuLUz9U3MCo0NSoEALzylcsNAAAA';
const ARTICLE = 'https://traveltriangle.com/blog/places-to-visit-in-antarctica/';

function read(text: string): SavedList {
  const list = readSavedList(text);
  if (typeof list === 'string') throw new Error(`not read: ${list}`);
  return list;
}

/** All rows of a text, by RFC 4180. */
function rows(text: string) {
  const found: (readonly string[] | undefined)[] = [];
  const lines: number[] = [];
  for (let at = 0, line = 1; at < text.length;) {
    const step = readRow(text, at, line);
    found.push(step.row.fields);
    lines.push(step.row.line);
    at = step.next;
    line = step.nextLine;
  }
  return { found, lines };
}

describe('CSV as in the examples of RFC 4180, section 2', () => {
  test.each([
    ['1 and 2', 'aaa,bbb,ccc\r\nzzz,yyy,xxx', [['aaa', 'bbb', 'ccc'], ['zzz', 'yyy', 'xxx']]], // prettier-ignore
    ['5', '"aaa","bbb","ccc"\r\nzzz,yyy,xxx', [['aaa', 'bbb', 'ccc'], ['zzz', 'yyy', 'xxx']]], // prettier-ignore
    ['6', '"aaa","b\r\nbb","ccc"\r\nzzz,yyy,xxx', [['aaa', 'b\r\nbb', 'ccc'], ['zzz', 'yyy', 'xxx']]], // prettier-ignore
    ['7', '"aaa","b""bb","ccc"', [['aaa', 'b"bb', 'ccc']]],
  ])('rule %s', (_rule, text, expected) => {
    expect(rows(text).found).toEqual(expected);
  });

  test('spaces belong to a field, and a comma at the end begins another', () => {
    expect(rows(' a , b,\n').found).toEqual([[' a ', ' b', '']]);
  });

  test('lines are counted within quoted fields, whatever ends them', () => {
    expect(rows('a\r\n"b\r\nc\nd\re"\rf\ng').lines).toEqual([1, 2, 6, 7]);
  });

  test('a row with a wrong quote is given up, and the next line is read', () => {
    expect(rows('"a"b,c\nd\n"e\nf').found).toEqual([undefined, ['d'], undefined, ['f']]);
  });
});

describe('the list', () => {
  const HEADER = 'Title,Note,URL,Tags,Comment';

  test("holds Google's documented values", () => {
    const note = 'Nice to tour even if there is no game going on.';
    const list = read(
      [
        'The ultimate trip to Antarctica',
        '',
        HEADER,
        `Wrigley Field,${note},${WRIGLEY_FIELD},🌹 Date night;🎿 Ski resorts,`,
        `Coolest places in Antarctica,,${ARTICLE},,Top rated motherboard`,
        '',
      ].join('\r\n'),
    );
    expect(list).toMatchObject({
      description: 'The ultimate trip to Antarctica',
      unread: [],
      columns: 'named',
      unknownColumns: 0,
    });
    expect(list.entries).toEqual([
      {
        line: 4,
        title: 'Wrigley Field',
        note,
        url: WRIGLEY_FIELD,
        tags: ['🌹 Date night', '🎿 Ski resorts'],
        address: expect.objectContaining({ kind: 'place', name: 'Wrigley Field' }),
      },
      {
        line: 5,
        title: 'Coolest places in Antarctica',
        url: ARTICLE,
        tags: [],
        comment: 'Top rated motherboard',
        address: { kind: 'other' },
      },
    ]);
  });

  test('may begin with a byte order mark and have quotes, commas and lines in a field', () => {
    const list = read(
      `\u{FEFF}${HEADER}\r\n"A, ""B""","one\r\n\r\ntwo",${WRIGLEY_FIELD},,\r\nC,,,,`,
    );
    expect(list.description).toBeUndefined();
    expect(list.entries).toMatchObject([
      { line: 2, title: 'A, "B"', note: 'one\r\n\r\ntwo' },
      { line: 5, title: 'C', address: { kind: 'unknown' } },
    ]);
  });

  test.each([
    ['with commas', 'Lakes, woods, and more', 'Lakes, woods, and more'],
    ['that is quoted', '"Lakes, ""woods""\nand more"', 'Lakes, "woods"\nand more'],
    ['that only begins with quotes', '"Lakes" and woods', '"Lakes" and woods'],
    ['with a quote that is not closed', '"Lakes', '"Lakes'],
    ['of several lines', 'Lakes,\nand "woods', 'Lakes,\nand "woods'],
  ])('can have a description %s', (_what, written, description) => {
    const list = read(`${written}\n\n${HEADER}\nA,,${WRIGLEY_FIELD},,\n`);
    expect(list).toMatchObject({ description, columns: 'named', entries: [{ title: 'A' }] });
  });

  test('finds the columns of a header in another language, and says that it guessed', () => {
    const rest = `A,n,${WRIGLEY_FIELD},x;y,c`;
    const expected = { title: 'A', note: 'n', url: WRIGLEY_FIELD, tags: ['x', 'y'], comment: 'c' };
    for (const start of ['', 'Seen\n\n', 'Lakes, woods\n\n']) {
      const list = read(`${start}Titel,Notiz,Adresse,Stichwörter,Kommentar\n${rest}`);
      expect(list).toMatchObject({ columns: 'guessed', entries: [expected] });
      expect(list.description).toBe(start.trim() || undefined);
    }
    const spaced = read(`Titel,Notiz,URL,Stichwörter,Kommentar\n\n${rest}`);
    expect(spaced).toMatchObject({ columns: 'guessed', entries: [expected] });
    expect(spaced.description).toBeUndefined();
  });

  test('can lack columns, have them in another order, or have unknown ones', () => {
    expect(read(`URL,Title\n${WRIGLEY_FIELD},A`)).toMatchObject({
      columns: 'named',
      unknownColumns: 0,
      entries: [{ title: 'A', url: WRIGLEY_FIELD, tags: [] }],
    });
    expect(read(`Title,Colour,URL\nA,red,${WRIGLEY_FIELD}`).unknownColumns).toBe(1);
    expect(read(`Adresse,Titel\n${WRIGLEY_FIELD},A`)).toMatchObject({
      columns: 'guessed',
      entries: [{ title: 'A', url: WRIGLEY_FIELD }],
    });
    expect(read(`item_content_url\n${WRIGLEY_FIELD}`)).toMatchObject({
      columns: 'guessed',
      entries: [{ url: WRIGLEY_FIELD }],
    });
  });

  test('without a header loses no entry', () => {
    const list = read(`A,,${WRIGLEY_FIELD},,\nB,,${ARTICLE},,`);
    expect(list).toMatchObject({ columns: 'guessed', entries: [{ title: 'A' }, { title: 'B' }] });
  });

  test('says which rows it cannot read, and reads the others', () => {
    const list = read(`${HEADER}\nA,,,,\n"B"x,,,,\nC,,,,,more\n,,,,\n\nD\nE,,,,,\n"F,,,,\nG,,,,`);
    expect(list.entries.map(({ line, title }) => [line, title])).toEqual([
      [2, 'A'],
      [7, 'D'],
      [8, 'E'],
      [10, 'G'],
    ]);
    expect(list.unread).toEqual([
      { line: 3, fault: 'quotes' },
      { line: 4, fault: 'fields' },
      { line: 9, fault: 'quotes' },
    ]);
  });

  test('can be empty', () => {
    expect(read(HEADER).entries).toEqual([]);
    expect(read(`Lakes\n\n${HEADER}\n,,,,\n`)).toMatchObject({ description: 'Lakes', entries: [] });
  });

  test('is refused with a reason when it is not one', () => {
    expect(readSavedList('')).toBe('empty');
    expect(readSavedList('\u{FEFF}\r\n\r\n')).toBe('empty');
    expect(readSavedList('PK\u{3}\u{4}\0\0')).toBe('foreign');
    expect(readSavedList('name,size\na,1')).toBe('foreign');
    expect(readSavedList('{"type":"FeatureCollection"}')).toBe('foreign');
    expect(readSavedList(' '.repeat(MAX_SAVED_LIST_LENGTH + 1))).toBe('large');
  });

  test('has a largest number of rows', () => {
    const most = `${HEADER}\n${'A\n'.repeat(MAX_SAVED_LIST_ROWS)}`;
    expect(read(most).entries).toHaveLength(MAX_SAVED_LIST_ROWS);
    expect(readSavedList(`${most}A`)).toBe('large');
  });

  test('never makes the reader throw, however damaged', () => {
    const random = seeded(207);
    const whole = `Lakes\r\n\r\n${HEADER}\r\n"A, ""B""","x\ny",${WRIGLEY_FIELD},a;b,\r\nC,,${ARTICLE},,`;
    const pieces = ['"', ',', '\n', '\r', '%', '\0', '\u{D800}', 'https://', '!1s0x', ';', ''];
    for (let i = 0; i < 3000; i++) {
      let text = whole;
      for (let edits = 0; edits < 3; edits++) {
        const at = Math.floor(random() * text.length);
        const piece = pieces[Math.floor(random() * pieces.length)] ?? '';
        text = text.slice(0, at) + piece + text.slice(at + Math.floor(random() * 4));
      }
      expect(() => readSavedList(text), JSON.stringify(text)).not.toThrow();
    }
  });
});

describe('what a list would add', () => {
  const HEADER = 'Title,Note,URL,Tags,Comment';
  const draft = (...rows: string[]) => {
    const made = draftSavedList([HEADER, ...rows].join('\n'));
    if (typeof made === 'string') throw new Error(`not read: ${made}`);
    return made;
  };

  test('has the places, and counts the other entries', () => {
    const list = draft(
      `Wrigley Field,,${WRIGLEY_FIELD},,`,
      `Chess,,${PRODUCT},,`,
      'Somewhere,,,,',
      'A"b,,,,,,x',
    );
    expect(list).toEqual({
      places: [
        {
          title: 'Wrigley Field',
          url: WRIGLEY_FIELD,
          tags: [],
          name: 'Wrigley Field',
          cellId: '880fd3b2e59adf21',
          cid: '1cea3ee176ddd646',
        },
        { title: 'Somewhere', tags: [] },
      ],
      unclear: 1,
      others: 1,
      repeated: 0,
      unread: [{ line: 5, fault: 'fields' }],
      guessed: false,
    });
  });

  test('has a place once, with all that is said about it', () => {
    const other = 'https://maps.google.com/?cid=2083546915695089222';
    const list = draft(
      `Wrigley Field,Tour,${WRIGLEY_FIELD},a;b,`,
      `Ballpark,Ivy,${other},b;c,Good`,
      'Lake,,,,',
      'Lake,,,,',
    );
    expect(list.repeated).toBe(2);
    expect(list.unclear).toBe(1);
    expect(list.places).toMatchObject([
      { title: 'Wrigley Field', note: 'Tour\nIvy', url: WRIGLEY_FIELD, tags: ['a', 'b', 'c'], comment: 'Good' }, // prettier-ignore
      { title: 'Lake' },
    ]);
  });

  test('has the position of a dropped pin, and none from an id', () => {
    const pin = 'https://www.google.com/maps/search/47.5951518,-122.3316393';
    const [first, second] = draft(`Pin,,"${pin}",,`, `W,,${WRIGLEY_FIELD},,`).places;
    expect(first?.position).toEqual({ lat: 47.5951518, lon: -122.3316393 });
    expect(second?.position).toBeUndefined();
  });

  test('is refused for the CSV of another product', () => {
    const channel =
      'Channel Id,Channel Url,Channel Title\nx,http://www.youtube.com/channel/x,Made up';
    expect(draftSavedList(channel)).toBe('foreign');
    expect(draftSavedList(`Titel,Notiz,URL\nA,,${WRIGLEY_FIELD}`)).toMatchObject({ guessed: true });
    expect(draftSavedList(HEADER)).toMatchObject({ places: [] });
  });
});

describe('the address', () => {
  test('of a place has its name and both ids', () => {
    expect(readSavedAddress(WRIGLEY_FIELD)).toMatchObject({
      kind: 'place',
      name: 'Wrigley Field',
      cellId: '880fd3b2e59adf21',
      cid: '1cea3ee176ddd646',
    });
  });

  test('gives a hint near the place, which is not a position', () => {
    const address = readSavedAddress(WRIGLEY_FIELD);
    if (address.kind !== 'place' || !address.hint) throw new Error('no hint');
    expect(address.position).toBeUndefined();
    // Coordinates of the article on Wrigley Field in the English Wikipedia, on 2027-01-01.
    const field = { lat: 41.94805556, lon: -87.65555556 };
    const { nearLat: lat, nearLon: lon } = address.hint;
    expect(distance(field, { lat, lon })).toBeLessThan(1000);
  });

  test('can be in any country of Google, with a view, escapes, or without a name', () => {
    const ids = 'data=!4m2!3m1!1s0x0:0x1CEA3EE176DDD646';
    for (const host of ['www.google.co.uk/maps', 'google.de/maps', 'maps.google.com']) {
      expect(
        readSavedAddress(`https://${host}/place/Caf%C3%A9+%26+Bar/@45.1,-93.2,17z/${ids}`),
      ).toEqual({ kind: 'place', name: 'Café & Bar', cid: '1cea3ee176ddd646' });
    }
    expect(readSavedAddress(`https://www.google.com/maps/place//${ids}`)).toEqual({
      kind: 'place',
      cid: '1cea3ee176ddd646',
    });
    expect(readSavedAddress('https://www.google.com/maps/place/100%+Real')).toEqual({
      kind: 'place',
      name: '100% Real',
    });
  });

  // https://developers.google.com/maps/documentation/places/web-service/legacy/details,
  // converted with Python: hex(10281119596374313554).
  test('can have the second id alone, in decimal digits', () => {
    expect(readSavedAddress('https://maps.google.com/?cid=10281119596374313554')).toEqual({
      kind: 'place',
      cid: '8eaddfcd1b32ca52',
    });
    expect(readSavedAddress('https://maps.google.com/?cid=99999999999999999999').kind).toBe(
      'unknown',
    );
  });

  // https://developers.google.com/maps/documentation/urls/get-started
  test('can be that of a position', () => {
    const position = { lat: 47.5951518, lon: -122.3316393 };
    for (const url of [
      'https://www.google.com/maps/search/?api=1&query=47.5951518%2C-122.3316393',
      'https://www.google.com/maps/search/47.5951518,-122.3316393',
      'https://www.google.com/maps/place/47.5951518,-122.3316393',
    ]) {
      expect(readSavedAddress(url)).toEqual({ kind: 'place', position });
    }
    expect(readSavedAddress('https://www.google.com/maps/search/91,0').kind).toBe('unknown');
  });

  test.each([
    PRODUCT,
    SEARCH,
    ARTICLE,
    'https://www.google.com/imgres?imgurl=https://images.unsplash.com/photo-1608848461950-0fe51dfc41cb&h=1500',
    'https://www.google.com/maps/dir/?api=1&origin=Space+Needle+Seattle+WA',
    'https://www.google.com.example.org/maps/place/A',
    'https://example.org/maps/place/A',
  ])('is not that of a place: %s', (url) => {
    expect(readSavedAddress(url)).toEqual({ kind: 'other' });
  });

  test.each([
    '',
    'Wrigley Field',
    'https://',
    'https://maps.app.goo.gl/abc',
    'https://goo.gl/maps/abc',
    'https://www.google.com/maps',
    'https://www.google.com/maps/search/?api=1&query=pizza+seattle+wa',
    'https://www.google.com/maps/something/new',
  ])('does not tell: %j', (url) => {
    expect(readSavedAddress(url)).toEqual({ kind: 'unknown' });
  });
});

describe('the centre of an S2 cell', () => {
  // TestCellIDLatLng of the S2 library in Go, which has the values from the one in C++:
  // https://github.com/golang/geo/blob/bacad59e7a942a9469e8d8885ed7c0d741f9ab35/s2/cellid_test.go
  test.each([
    ['47a1cbd595522b39', 49.703498679, 11.770681595],
    ['46525318b63be0f9', 55.685376759, 12.588490937],
    ['52b30b71698e729d', 45.486546517, -93.449700022],
    ['46ed8886cfadda85', 58.299984854, 23.049300056],
    ['3663f18a24cbe857', 34.36443904, 108.330699969],
    ['10a06c0a948cf5d', -30.694551352, -30.048758753],
    ['2b2bfd076787c5df', -25.285264027, 133.823116966],
    ['b09dff882a7809e1', -75.000000031, 0.000000133],
    ['94daa3d000000001', -24.694439215, -47.537363213],
    ['87a1000000000001', 38.899730392, -99.901813021],
    ['4fc76d5000000001', 81.647200334, -55.63171294],
    ['3b00955555555555', 10.050986518, 78.29317061],
    ['1dcc469991555555', -34.055420593, 18.551140038],
    ['b112966aaaaaaaab', -69.219262171, 49.670072392],
  ])('%s', (id, lat, lon) => {
    const centre = s2CellCentre(id);
    // The published values have nine decimals.
    expect(centre?.lat).toBeCloseTo(lat, 8);
    expect(centre?.lon).toBeCloseTo(lon, 8);
  });

  test('exists only for the id of a cell', () => {
    // Faces 6 and 7, no last one, a last one at an odd place, and no number.
    for (const id of ['c000000000000001', 'e000000000000001', '0', '2', 'x', '', '1'.repeat(17)]) {
      expect(s2CellCentre(id), id).toBeUndefined();
    }
  });
});
