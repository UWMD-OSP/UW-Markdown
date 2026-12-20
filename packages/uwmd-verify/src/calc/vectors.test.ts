import { readdirSync, readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { runVector } from './vectors.js';
import { monthlyBoundary } from './accrual.js';

const vectors = JSON.parse(readFileSync(new URL('../../../../conformance/vectors/arithmetic.json', import.meta.url), 'utf8'));
for (const vector of vectors) {
  test(vector.id, () => expect(runVector(vector)).toEqual(vector.expected));
}
test('expectations are never inputs', () => {
  const wrong = { ...vectors[0], expected: { value: '0.00' } };
  expect(runVector(wrong)).not.toEqual(wrong.expected);
});
test('clamp against original anchor', () => {
  expect(monthlyBoundary('2028-01-30', 1)).toBe('2028-02-29');
  expect(monthlyBoundary('2028-01-30', 2)).toBe('2028-03-30');
  expect(monthlyBoundary('2028-02-29', 1, true)).toBe('2028-03-31');
});

test('legacy pow, irr and npv fixtures explicitly select binary64', () => {
  const root = new URL('../../../../conformance/calc/fixtures/', import.meta.url);
  const missing = [];
  for (const dir of readdirSync(root, { withFileTypes: true })) {
    if (!dir.isDirectory() || !/^(irr-|rfc0088-)/.test(dir.name)) continue;
    const calc = JSON.parse(readFileSync(new URL(`${dir.name}/calc.json`, root), 'utf8'));
    if (/\b(pow|irr|npv)\s*\(/.test(calc.formula) && calc.model !== 'binary64-fdlibm-1') missing.push(dir.name);
  }
  expect(missing).toEqual([]);
});
