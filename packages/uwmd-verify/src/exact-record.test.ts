import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import * as api from './index.js';

const raw = readFileSync(new URL('../../../conformance/vectors/patch/before.uwx.md', import.meta.url), 'utf8');
test('retains decimal evidence by occurrence, not rounded value or textual search', () => {
  for (const source of [raw, raw.replaceAll('\n', '\r\n')]) {
    const record = api.parseExactRecord(source);
    const model = JSON.parse(new TextDecoder().decode(api.canonicalRecordBytes(record)));
    expect(new TextDecoder().decode(api.canonicalRecordBytes(record))).toBe(readFileSync(new URL('../../../conformance/vectors/patch/canonical.json',import.meta.url),'utf8'));
    const path = '/sections/rent_roll/content/x~1~0';
    expect(model.sections.rent_roll.content['x/~']).toEqual(['1.40','1.40','0.00','1.23','9007199254740993']);
    expect(model.decimal_paths.filter((p: string) => p.startsWith(path))).toEqual([0,2,3,4].map(i => `${path}/${i}`));
    const token = record.decimals[`${path}/3`]!;
    expect(token).toMatchObject({lexeme:'123e-2', coefficient:'123', scale:2});
    expect(Buffer.from(source).subarray(token.span!.start, token.span!.end).toString()).toBe('123e-2');
    expect(Object.isFrozen(record.logical.sections)).toBe(true);
  }
});

const refusals: [string,string][] = JSON.parse(readFileSync(new URL('../../../conformance/vectors/patch/refusals.json',import.meta.url),'utf8'));
test.each(refusals)('refuses ambiguous source %s → %s', (before,after) => {
  expect(raw).toContain(before);
  expect(() => api.parseExactRecord(raw.replace(before,after))).toThrow();
});

test('wire carriers share the reviewed exact preimage and restore numeric types', async () => {
  const model = api.toUWEnvelope(api.parseUWFile(raw));
  const expected = readFileSync(new URL('../../../conformance/vectors/patch/canonical.json', import.meta.url),'utf8');
  expect(api.canonicalizeUWEnvelope(model)).toBe(expected);
  for (const restored of [api.parseUWJson(api.stringifyUWEnvelope(model)),
    await api.parseUWXml(await api.stringifyUWXml(model)),
    await api.decodeUWCSVBundle(await api.encodeUWCSVBundle(model))]) {
    expect(api.canonicalizeUWEnvelope(restored)).toBe(expected);
    expect(api.canonicalizeUWEnvelope(api.toUWEnvelope(api.fromUWEnvelope(restored)))).toBe(expected);
  }
  const wire = JSON.parse(expected);
  for (const paths of [null, [...wire.decimal_paths, '/missing'], ['/decimal_paths/0'], [...wire.decimal_paths].reverse()]) {
    expect(() => api.parseUWJson(JSON.stringify({...wire,decimal_paths:paths}))).toThrow();
  }
  expect(() => api.parseUWJson(JSON.stringify({...wire,unindexed:1}))).toThrow();
  expect(() => api.canonicalizeUWEnvelope({...model,extra:0.1})).toThrow(/REQ-06/);
});
