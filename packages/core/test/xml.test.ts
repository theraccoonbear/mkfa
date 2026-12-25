import { describe, expect, test } from 'vitest';
import { readXml, readXmlInSteps, XmlError } from '../src/xml.ts';
import { canonical } from './xmllint.ts';

/** What the reader reports, as Canonical XML without comments and processing instructions. */
function events(xml: string): string {
  const names: string[] = [];
  let out = '';
  readXml(xml, {
    open(name, _namespace, attributes) {
      const sorted = [...attributes].sort(([a], [b]) => (a < b ? -1 : 1));
      out += `<${name}${sorted.map(([key, value]) => ` ${key}="${escapeAttribute(value)}"`).join('')}>`;
      names.push(name);
    },
    text(text) {
      out += escape(text).replace(/>/g, '&gt;');
    },
    close() {
      out += `</${names.pop()}>`;
    },
  });
  return out;
}

const escape = (text: string) =>
  text.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/\r/g, '&#xD;');
const escapeAttribute = (text: string) =>
  escape(text).replace(/"/g, '&quot;').replace(/\t/g, '&#x9;').replace(/\n/g, '&#xA;');

describe('the content of well-formed XML agrees with libxml2', () => {
  test.each([
    '<a/>',
    '\u{FEFF}<a/>',
    '<a></a >',
    '<a\n b = "1"\tc=\'2\' />',
    '<?xml version="1.0"?><a/>',
    "<?xml version='1.0' encoding='UTF-8' standalone='yes' ?>\n<a/>\n",
    '<!-- x --><a><!-- <b> & - --></a><!-- y -->',
    '<?p?><a><?p-q r < & ?></a><?xmlish x?>',
    '<a>1 &lt; 2 &amp;&amp; 3 &gt; 2 &quot;&apos;</a>',
    '<a b="&lt;&amp;&quot;&apos;&#10;&#x9;&#xD;">&#65;&#x1F600;&#13;</a>',
    '<a b="x\r\ny\rz\n\t">p\r\nq\rr</a>',
    '<a b=">">]] > ></a>',
    '<a>x<![CDATA[<b> & ]] &amp;]]>y<![CDATA[]]></a>',
    '<a><b>1</b><b c="2"/>\n<b/>t</a>',
    '<\u{E9}t\u{E9} \u{540D}="\u{1F600}">\u{85}</\u{E9}t\u{E9}>',
    '<_a.b-c1/>',
    '<__proto__ constructor="1"/>',
  ])('%j', async (xml) => {
    const expected = await canonical(xml);
    if (expected === undefined) throw new Error('libxml2 rejects this input');
    const content = expected.replace(/<!--.*?-->|<\?.*?\?>/gs, '').trim();
    expect(events(xml)).toBe(content);
  });
});

describe('malformed XML is refused, as by libxml2', () => {
  test.each([
    '',
    ' ',
    'a',
    'x<a/>',
    '<a/>x',
    '<a/>&#32;',
    '<a/><b/>',
    '<a/><![CDATA[]]>',
    '<a',
    '<a>',
    '<a><b>',
    '<a></a',
    '<a><b></a></b>',
    '</a>',
    '<a></a></a>',
    '<a></b>',
    '<a></a b="1">',
    '< a/>',
    '<1a/>',
    '<a/ >',
    '<a b/>',
    '<a b=/>',
    '<a b=1/>',
    '<a b="1/>',
    '<a b="1"c="2"/>',
    '<a b="1" b="2"/>',
    '<a b="<"/>',
    '<a b="&"/>',
    '<a 1="1"/>',
    '<a>&</a>',
    '<a>& b;</a>',
    '<a>&amp</a>',
    '<a>&nbsp;</a>',
    '<a>&#0;</a>',
    '<a>&#1;</a>',
    '<a>&#xD800;</a>',
    '<a>&#x110000;</a>',
    '<a>&#xG;</a>',
    '<a>&#X41;</a>',
    '<a>&#;</a>',
    '<a>]]></a>',
    '<a>\u{1}</a>',
    '<a>\u{FFFE}</a>',
    '<a><!-- a -- b --></a>',
    '<a><!-- a ---></a>',
    '<a><!-- a</a>',
    '<a><![CDATA[a</a>',
    '<a><![cdata[a]]></a>',
    '<a><?p</a>',
    '<a><? p?></a>',
    '<a><?xml version="1.0"?></a>',
    ' <?xml version="1.0"?><a/>',
    '<?xml?><a/>',
    '<?xml encoding="UTF-8"?><a/>',
    '<?xml version="1.0" standalone="maybe"?><a/>',
    '<?xml version="1.0"',
  ])('%j', async (xml) => {
    expect(await canonical(xml)).toBeUndefined();
    expect(() => events(xml)).toThrow(XmlError);
  });

  test('a lone surrogate', () => {
    expect(() => events(`<a>${String.fromCharCode(0xd800)}</a>`)).toThrow(XmlError);
  });
});

test('namespaces are resolved from the innermost declaration', () => {
  const seen: unknown[] = [];
  readXml('<a xmlns="u" xmlns:p="v"><p:b xmlns:p="w"/><p:c/><d xmlns=""/><q:e/></a>', {
    open: (name, namespace) => seen.push([name, namespace]),
    text: () => undefined,
    close: () => undefined,
  });
  expect(seen).toEqual([
    ['a', 'u'],
    ['b', 'w'],
    ['c', 'v'],
    ['d', ''],
    ['e', undefined],
  ]);
});

test.each([
  ['<!DOCTYPE a><a/>', 'DOCTYPE'],
  ['<!DOCTYPE a [<!ENTITY b "c">]><a>&b;</a>', 'DOCTYPE'],
  ['<a>'.repeat(101) + '</a>'.repeat(101), 'nested more than 100 deep'],
  [
    `<a${Array.from({ length: 1001 }, (_, i) => ` b${i}=""`).join('')}/>`,
    'more than 1000 attributes',
  ],
  [`<${'a'.repeat(1001)}/>`, 'invalid element name'],
])('well-formed but refused (case %#)', (xml, message) => {
  expect(() => events(xml)).toThrow(message);
});

test('100 levels are read', () => {
  const xml = '<a>'.repeat(100) + '</a>'.repeat(100);
  expect(events(xml)).toBe(xml);
});

describe('long inputs are read in short steps', () => {
  test('a text with references, wherever a step ends', () => {
    for (let shift = 0; shift < 8; shift++) {
      const pieces: string[] = [];
      const handler = { open() {}, text: (text: string) => void pieces.push(text), close() {} };
      const start = 'x'.repeat(shift);
      const steps = [
        ...readXmlInSteps(`<a>${start}${'&#x1F600;&lt;'.repeat(20_000)}</a>`, handler),
      ];
      expect(pieces.join('')).toBe(start + '\u{1F600}<'.repeat(20_000));
      expect(steps.length).toBeGreaterThan(10);
    }
  });

  test.each([
    ['spaces', `<a${' '.repeat(200_000)}/>`],
    ['spaces in an end tag', `<a></a${' '.repeat(200_000)}>`],
    ['one attribute', `<a b="${'x'.repeat(200_000)}"/>`],
    [
      'many attributes',
      `<a${Array.from({ length: 900 }, (_, i) => ` b${i}="${'x'.repeat(200)}"`).join('')}/>`,
    ],
  ])('a tag with too much in it is refused: %s', (_name, xml) => {
    expect(() => readXml(xml, { open() {}, text() {}, close() {} })).toThrow(
      'a tag is longer than 100000 characters',
    );
  });
});
