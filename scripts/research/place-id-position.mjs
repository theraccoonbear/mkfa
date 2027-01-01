/* global console, process */
// One-off research (#208): how far the position hidden in the first id of a Google Maps address is
// from the place. Google does not document that the id is an S2 cell id.
//
// The ids come from published data, never from a Google page:
// - Overture Maps places whose website is a Google Maps address (place-data-extract.sql, IDS.json).
//   Such an address also holds the position of the pin ("!3d…!4d…"), which is the reference.
// - Articles of the Simple English Wikipedia and of Wikivoyage that link to Google Maps, from the
//   dumps of dumps.wikimedia.org (externallinks, geo_tags and page, as .sql.gz). The reference is the
//   pin, or else the position of the article when it has the name of the place.
//
// Usage: node scripts/research/place-id-position.mjs IDS.json DUMPS_DIRECTORY [ERRORS.json]
// With the third argument, the errors of places with a fixed address are written for the match test.
import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { join } from 'node:path';
import { s2CellCentre } from '../../packages/core/src/saved-places/s2.ts';
import { distance, quantile, similarName } from './place-data-lib.mjs';

const [idsFile, dumps, errorsFile] = process.argv.slice(2);
if (!idsFile || !dumps) {
  console.error('usage: place-id-position.mjs IDS.json DUMPS_DIRECTORY [ERRORS.json]');
  process.exit(2);
}

/** Further off than this is no rough position but none at all. */
const NONSENSE_M = 100_000;
/** Kinds of Overture whose business comes to the customer, so the pin may stand for an area. */
const COMES_TO_YOU = /service|contractor|utility|agency|storage/;

function read(url) {
  const id = /!1s0x([0-9a-f]{1,16}):0x[0-9a-f]+/.exec(url)?.[1];
  const pin = /!3d(-?[\d.]+)!4d(-?[\d.]+)/.exec(url);
  const name = /\/maps\/place\/([^/@?]+)/.exec(url)?.[1]?.replaceAll('+', ' ');
  let text = null;
  try {
    text = name ? decodeURIComponent(name) : null;
  } catch {
    // a name that is not encoded properly is no name
  }
  return { id, text, pin: pin && { lat: Number(pin[1]), lon: Number(pin[2]) } };
}

const samples = [];
const without = {};
function add(group, name, kind, url, article) {
  const { id, text, pin } = read(url);
  const reference = pin ?? (article && text && similarName(text, name) ? article : null);
  if (!id || !reference) return;
  const cell = s2CellCentre(id);
  if (!cell) {
    without[group] = (without[group] ?? 0) + 1;
    return;
  }
  samples.push({ group, name: text ?? name, kind, id, error: distance(cell, reference) });
}

const seen = new Set();
for (const line of readFileSync(idsFile, 'utf8').trim().split('\n')) {
  const place = JSON.parse(line);
  const { id } = read(place.url);
  if (!id || (id !== '0' && seen.has(id))) continue;
  seen.add(id);
  const kind = place.bc ?? '';
  add(COMES_TO_YOU.test(kind) || !kind ? 'services' : 'fixed', place.name, kind, place.url);
}

const sql = (wiki, table) =>
  gunzipSync(readFileSync(join(dumps, wiki + '-' + table + '.sql.gz'))).toString('utf8');
for (const wiki of ['simplewiki', 'enwikivoyage']) {
  const found = [];
  for (const [, page, path] of sql(wiki, 'externallinks').matchAll(
    /\(\d+,(\d+),'https?:\/\/[a-z.]*google\.[a-z.]*','(\/maps\/place(?:[^'\\]|\\.)*)'\)/g,
  ))
    found.push({ page, path: path.replaceAll(/\\(.)/g, '$1') });
  const pages = new Set(found.map(({ page }) => page));
  const at = new Map();
  for (const [, page, lat, lon] of sql(wiki, 'geo_tags').matchAll(
    /\(\d+,(\d+),'earth',1,(-?[\d.]+),(-?[\d.]+),/g,
  ))
    if (pages.has(page)) at.set(page, { lat: Number(lat), lon: Number(lon) });
  const titles = new Map();
  for (const [, page, title] of sql(wiki, 'page').matchAll(/\((\d+),0,'((?:[^'\\]|\\.)*)',/g))
    if (pages.has(page)) titles.set(page, title.replaceAll('\\', '').replaceAll('_', ' '));
  for (const { page, path } of found) {
    const { id } = read(path);
    if (!id || seen.has(id) || !titles.has(page)) continue;
    seen.add(id);
    add('wiki', titles.get(page), '', path, at.get(page));
  }
}

console.log('m\tids\tnone\tover 100 km\twithin 1 km\tp50\tp75\tp90\tp95\tp99\tmax, of the rest');
const row = (label, group) => {
  const all = samples.filter(group).map(({ error }) => error);
  const sorted = all.filter((e) => e <= NONSENSE_M).sort((a, b) => a - b);
  console.log(
    [
      label,
      all.length,
      without[label] ?? 0,
      all.length - sorted.length,
      sorted.filter((e) => e <= 1000).length,
      ...[0.5, 0.75, 0.9, 0.95, 0.99, 1].map((p) => Math.round(quantile(sorted, p))),
    ].join('\t'),
  );
};
row('fixed', (s) => s.group === 'fixed');
row('services', (s) => s.group === 'services');
row('wiki', (s) => s.group === 'wiki');
const food = /restaurant|eatery|cafe|coffee|bar|pub|bakery|food/;
row('food', (s) => s.group === 'fixed' && food.test(s.kind));
if (process.env.VERBOSE)
  for (const s of samples.filter((s) => s.group === 'wiki').sort((a, b) => b.error - a.error))
    console.log(Math.round(s.error), s.name, s.id);
if (errorsFile)
  writeFileSync(
    errorsFile,
    JSON.stringify(samples.filter((s) => s.group === 'fixed').map((s) => Math.round(s.error))) +
      '\n',
  );
