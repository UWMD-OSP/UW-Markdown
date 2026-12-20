import { expect, test } from 'vitest';
import { evaluateCalc } from './index.js';
import { parseUWFile } from '../parser.js';
import { ExactDecimal as Q } from './exact.js';

test('admit the source numeral and reduce before testing the limit', () => {
  expect(Q.parse('1.400e1').canonical).toBe('14.00');
  expect(Q.parse('-0e-2').canonical).toBe('0.00');
  expect(Q.parse('9007199254740993.005').fixed(2)).toBe('9007199254740993.01');
  expect(new Q(10n ** 4096n, 10n).n).toBe(10n ** 4095n);
  expect(() => new Q(10n ** 4096n)).toThrow('NUM-03');
});

test('ordered reductions and branches operate on rationals, not rounded display values', () => {
  const parsed = parseUWFile('---\nuw_version: "3.0"\n---\n');
  const run = (formula: string) => evaluateCalc({ id: 'probe', label: 'Probe', formula,
    deterministic: true, model: 'decimal-core-1', round_to: 2 }, { parsed, prior_results: {}, locale: 'en-US' });
  expect(run('sum(0.1, 0.2) == 0.3 && 1/3 < 0.334 ? avg(1, 2) : 1/0').decimal).toBe('1.50');
  expect(run('max(1/3, 0.33) - min(-2, -1)').decimal).toBe('2.33');
  expect(run('floor(-1.1) + ceil(0.1) + abs(-1.005)').decimal).toBe('0.01');
  expect(run('coalesce(missing, 0, 2)').decimal).toBe('0.00');
  expect(run('1 && true').error?.code).toBe('CALC-TYPE-001');
});
