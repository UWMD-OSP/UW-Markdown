import { expect, test } from 'vitest';
import { parseUWFile } from '../parser.js';
import { evaluateCalc } from './index.js';

function calc(formula: string, unit = 'x', currency = 'KWD') {
  const parsed = parseUWFile(`---
uw_version: "3.0"
${currency ? `currency_code: ${currency}` : ''}
x: 9007199254740993
---
` +
    '```json uw:section=valuation\n{"purchase_price":9007199254740993}\n```');
  return evaluateCalc({ id: 'test', label: 'Test', formula, unit, deterministic: true, model: 'decimal-core-1' },
    { parsed, prior_results: {}, locale: 'en-US' });
}
test('exact dispatch preserves JSON, YAML and literal evidence', () => {
  for (const ref of ['valuation.purchase_price', 'x', '9007199254740993']) {
    expect(calc(`${ref} - 9007199254740992 + 5e-4`, '$')).toMatchObject({ value: 1.001, decimal: '1.001' });
  }
  expect(calc('1.5', '$', 'JPY').value).toBe(2);
  expect(calc('1', '$', '').error?.code).toBe('REQ-02');
  expect(calc('1', '$', 'XYZ').error?.code).toBe('REQ-05');
  expect(calc('1/0').error?.code).toBe('NUM-01');
  expect(calc('false ? pow(1, 2) : 1').error?.code).toBe('REQ-05');
  expect(calc('round(999.987 * 1.234567 * 8760, 0) * 0.08765', '$', 'USD').value).toBe(947905.47);
});
