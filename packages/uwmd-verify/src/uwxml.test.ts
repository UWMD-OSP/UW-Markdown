import fc from 'fast-check';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { areEnvelopesEquivalent, toUWEnvelope } from './envelope.js';
import { parseUWFile } from './parser.js';
import { UW_JSON_CODEC } from './uwjson.js';
import type { ParsedUWFile } from './types.js';
import { parseUWXml, parseUWXmlVerified, stringifyUWXml, UWXmlError } from './uwxml.js';

const envelope = toUWEnvelope({
  frontmatter: {
    uw_version: '3.0',
    deal_id: 'uw_xml',
    deal_name: 'XML & Unicode — 東京',
  } as ParsedUWFile['frontmatter'],
  sections: {},
  prose: {},
  pipeline_log: [],
  custom_calculations: [],
  custom_scenarios: [],
  extensions: {},
  superseded: {},
  raw: '',
});
envelope['x unsafe/key'] = { nullValue: null, values: [true, 2, 'a < b'] };

describe('UW XML 3.0', () => {
  it('round-trips the envelope and restores unsafe JSON keys', async () => {
    const xml = await stringifyUWXml(envelope);
    expect(xml).toContain('<uw:member name-json="&quot;x unsafe/key&quot;"><uw:value type="object">');
    const decoded = await parseUWXml(xml);
    expect(areEnvelopesEquivalent(decoded, envelope)).toBe(true);
    expect(decoded.semantic_digest).toMatch(/^sha256:[0-9a-f]{64}$/);
  });

  it('restores a __proto__ member as an own key without touching the prototype', async () => {
    // §4 forbids key sanitization, so the key must survive the round trip —
    // as data on the envelope, never as a mutation of Object.prototype.
    const hostile = { ...envelope };
    Object.defineProperty(hostile, '__proto__', {
      value: { polluted: true },
      writable: true,
      enumerable: true,
      configurable: true,
    });
    const decoded = await parseUWXml(await stringifyUWXml(hostile));
    expect(Object.hasOwn(decoded, '__proto__')).toBe(true);
    expect((decoded as Record<string, unknown>).__proto__).toEqual({ polluted: true });
    expect(({} as Record<string, unknown>).polluted).toBeUndefined();
    expect(Object.getPrototypeOf(decoded)).toBe(Object.prototype);
  });

  it('matches UW JSON semantic identity across the bundled golden deal', async () => {
    const source = readFileSync(
      resolve(process.cwd(), '..', '..', 'conformance', 'rfc-0089', 'fixtures', 'complete-current.uwx.md'),
      'utf8',
    );
    const golden = toUWEnvelope(parseUWFile(source));
    const json = await UW_JSON_CODEC.encode(golden);
    const xml = await stringifyUWXml(golden);
    const fromJson = await UW_JSON_CODEC.decode(json);
    const fromXml = await parseUWXml(xml);
    expect(fromXml.semantic_digest).toBe(fromJson.semantic_digest);
    expect(areEnvelopesEquivalent(fromXml, fromJson)).toBe(true);
  });
  it('has no numeric value type in the schema or the decoder', async () => {
    const xsd = readFileSync(resolve(process.cwd(), '..', '..', 'spec', 'schemas', 'uw-document-envelope.xsd'), 'utf8');
    const types = [...xsd.matchAll(/<xs:enumeration value="([^"]+)"\/>/g)].map(match => match[1]);
    expect(types).toEqual(['object', 'array', 'string', 'boolean', 'null']);
    const xml = await stringifyUWXml(envelope);
    expect(new Set([...xml.matchAll(/ type="([^"]+)"/g)].map(match => match[1]))).toEqual(new Set(types));
    const numeric = xml.replace(/<uw:value type="string">(?:&quot;|")2(?:&quot;|")<\/uw:value>/, '<uw:value type="number">2</uw:value>');
    expect(numeric).not.toBe(xml);
    await expect(parseUWXml(numeric)).rejects.toThrow(/numeric wire value/);
  });
  it('is deterministic apart from semantic-equivalent volatile fields', async () => {
    expect(await stringifyUWXml(envelope)).toBe(await stringifyUWXml(envelope));
  });

  it('rejects declarations, decoded duplicates, structural text and tampering', async () => {
    await expect(parseUWXml('<!DOCTYPE x><uw:document/>')).rejects.toThrow(UWXmlError);
    const xml = await stringifyUWXml(envelope);
    const member = /<uw:member name-json="&quot;format_version&quot;">[\s\S]*?<\/uw:member>/.exec(xml)![0];
    await expect(parseUWXml(xml.replace(member, member + member))).rejects.toThrow(/duplicate XML name/);
    await expect(parseUWXml(xml.replace('XML &amp; Unicode', 'Tampered'))).rejects.toThrow(/semantic digest/);
    await expect(parseUWXml(xml.replace('format-version="3.0"', 'format-version="3.0" surprise="true"'))).rejects.toThrow(/mapping attributes/);
    await expect(parseUWXml(xml.replace('<uw:value type="object">', '<uw:value type="object">not-whitespace'))).rejects.toThrow(/mixed content/);
    await expect(parseUWXml(xml.replace('<uw:value type="object">', '<uw:unknown type="object">'))).rejects.toThrow(UWXmlError);
  });
  it('requires the current complete subject on both XML decoding entry points', async () => {
    const xml = (await stringifyUWXml(envelope)).replace(/<uw:member name-json="&quot;semantic_digest&quot;">[\s\S]*?<\/uw:member>/, '');
    await expect(parseUWXml(xml)).rejects.toThrow(/semantic digest/);
    await expect(parseUWXmlVerified(xml)).rejects.toThrow(/semantic digest/);
  });
  it('enforces input and nesting limits', async () => {
    const xml = await stringifyUWXml(envelope);
    await expect(parseUWXml(xml, { maxBytes: 20 })).rejects.toThrow(UWXmlError);
    await expect(parseUWXml(xml, { maxDepth: 1 })).rejects.toThrow();
  });
});


describe('XML2 direct JSON-value admission', () => {
  it.each(['\ud800', '\ud801', '\udc00'])('refuses unpaired values and member names %j', async value => {
    for (const invalid of [{ value }, { [value]: 'kept' }]) await expect(stringifyUWXml({ ...envelope, invalid })).rejects.toBeInstanceOf(UWXmlError);
  });
  it('refuses nonfinite values before writing a carrier', async () => {
    await expect(stringifyUWXml({ ...envelope, invalid: Number.NaN })).rejects.toThrow(/nonfinite/);
  });
});


describe('seeded XML carrier adversarial properties', () => {
  it('round-trips Unicode, quote/control characters, unsafe keys and finite number extremes', async () => {
    await fc.assert(fc.asyncProperty(fc.fullUnicodeString({ maxLength: 32 }), fc.double({ noNaN: true, noDefaultInfinity: true }), async (text, number) => {
      const input = structuredClone(envelope);
      if (!Number.isSafeInteger(number)) {
        await expect(stringifyUWXml({...input,unbound:number})).rejects.toThrow(/REQ-06/);
        number = Number.MAX_SAFE_INTEGER;
      }
      input['x_synthetic_fuzz'] = { [text]: [text, number, null, true, '\u0000\n\r\t"<&', '\u00e9', 'e\u0301'] };
      const before = JSON.stringify(input);
      const output = await parseUWXml(await stringifyUWXml(input));
      expect(areEnvelopesEquivalent(output, input)).toBe(true);
      expect(JSON.stringify(input)).toBe(before);
    }), { seed: 128009, numRuns: 65 });
  });
  it('refuses truncated roots and an explicit byte budget without admitting partial documents', async () => {
    const xml = await stringifyUWXml(envelope); const close = xml.lastIndexOf('</');
    await fc.assert(fc.asyncProperty(fc.integer({ min: 0, max: close }), async cut => {
      await expect(parseUWXml(xml.slice(0, cut))).rejects.toBeInstanceOf(UWXmlError);
    }), { seed: 128010, numRuns: 60 });
    await expect(parseUWXml(xml, { maxBytes: new TextEncoder().encode(xml).length - 1 })).rejects.toBeInstanceOf(UWXmlError);
  });
});
