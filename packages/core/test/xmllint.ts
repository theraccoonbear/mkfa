/// <reference types="node" />
import { readFileSync } from 'node:fs';
import { validateXML } from 'xmllint-wasm';

const schema = readFileSync(new URL('./fixtures/gpx-1.1.xsd', import.meta.url), 'utf8');

/** What libxml2 finds wrong with the text against the official GPX 1.1 schema. */
export async function schemaErrors(xml: string): Promise<string[]> {
  try {
    const { valid, errors, rawOutput } = await validateXML({ xml, schema });
    return valid ? [] : [...errors.map((error) => error.message), rawOutput];
  } catch (error) {
    return [notWellFormed(error)];
  }
}

/** Canonical XML according to libxml2, or undefined when it finds the text malformed. */
export async function canonical(xml: string): Promise<string | undefined> {
  const { valid, normalized, rawOutput } = await validateXML({ xml, normalization: 'c14n' });
  if (valid) return normalized;
  if (!rawOutput.includes('parser error')) throw new Error(rawOutput);
  return undefined;
}

/** Exit code 1 is a document that does not parse; anything else is a broken test setup. */
function notWellFormed(error: unknown): string {
  if (error instanceof Error && 'code' in error && error.code === 1) return error.message;
  throw error;
}
