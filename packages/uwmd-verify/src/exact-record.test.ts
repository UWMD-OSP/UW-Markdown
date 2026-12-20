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
