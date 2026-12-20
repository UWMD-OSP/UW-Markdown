import { expect, test } from 'vitest';
import { parseUWFile } from '../parser.js';
import { evaluateCalc } from './index.js';

function calc(formula: string, unit = 'x', currency = 'KWD') {
  const parsed = parseUWFile(`---
uw_version: "3.0"
${currency ? `currency_code: ${currency}` : ''}
x: 9007199254740993
---
\`\`\`json uw:section=valuation
{"purchase_price":9007199254740993}
\`\`\``);
  return evaluateCalc({ id: 'test', label: 'Test', formula, unit, deterministic: true, model: 'decimal-core-1' },
    { parsed, prior_results: {}, locale: 'en-US' });
}
test('exact dispatch preserves JSON, YAML and literal evidence', () => {
  for (const ref of ['valuation.purchase_price', 'x', '9007199254740993']) {
    expect(calc(`${ref} - 9007199254740992 + 5e-4`, '$')).toMatchObject({ value: 1.001, decimal: '1.001' });
  }
  expect(calc('1.5', '$', 'JPY').value).toBe(2);
  expect(calc('valuation.missing', '$', '')).toMatchObject({ ok: true, value: null });
  expect(calc('1', '$', '').error?.code).toBe('REQ-02');
  expect(calc('1', '$', 'XYZ').error?.code).toBe('REQ-05');
  expect(calc('1/0').error?.code).toBe('NUM-01');
  expect(calc('sum(1, null, 2)')).toMatchObject({ ok: true, value: null });
  expect(calc('false ? pow(1, 2) : 1').error?.code).toBe('REQ-05');
  expect(calc('round(999.987 * 1.234567 * 8760, 0) * 0.08765', '$', 'USD').value).toBe(947905.47);
});

const periods = `---
uw_version: "3.0"
---
\`\`\`json uw:section=dcf
{"annual_cash_flows":[{"year":2,"amount":0},{"year":1,"amount":9007199254740993}],"year_1":9007199254740993}
\`\`\`
\`\`\`json uw:section=noi_model
{"projections":{"year_1":{"amount":9007199254740993}}}
\`\`\``;

function periodCalc(formula: string, parsed = parseUWFile(periods), overrides = {}) {
  return evaluateCalc({ id: 'test', label: 'Test', formula, round_to: 2, deterministic: true, model: 'decimal-core-1' },
    { parsed, prior_results: { prior: 0.1 }, prior_decimals: { prior: '0.1' }, overrides, locale: 'en-US' });
}

test.each(['dcf.annual_cash_flows@Y1.amount', 'dcf.annual_cash_flows.Y1.amount',
  'dcf.Y1', 'noi_model.projections@Y1.amount', 'noi_model.projections.Y1.amount'])(
  'exact lookup uses the selected source field for %s', ref => {
    expect(periodCalc(`${ref} - 9007199254740992`).decimal).toBe('1.00');
  });

test('source evidence is required only for the parsed operand being read', () => {
  const parsed = structuredClone(parseUWFile(periods));
  const path = 'dcf.annual_cash_flows@Y1.amount';
  expect(periodCalc(path, parsed).error?.code).toBe('REQ-06');
  expect(periodCalc('dcf.year_1', parsed).error?.code).toBe('REQ-06');
  expect(periodCalc(`${path} + prior`, parsed, { [path]: 0.2 }).decimal).toBe('0.30');
  expect(periodCalc('true ? 1 : dcf.year_1', parsed).decimal).toBe('1.00');
});

test('exact numeric and boolean errors and dormant node limit', () => {
  for (const formula of ["'120000' / '100'", "1 < '2'", "-'1'"]) {
    expect(calc(formula).error?.code).toBe('NUM-02');
  }
  expect(calc('if(null, 1, 2)').error?.code).toBe('CALC-TYPE-001');
  const dormant = (n: number) => calc(`true ? 1 : sum(${Array(n).fill('0').join(',')})`);
  expect(dormant(1020).value).toBe(1);
  expect(dormant(1021).error?.code).toBe('CALC-LIMIT-001');
});

test.each(['dscr_noi', 'dscr_ncf', 'debt_yield_noi', 'debt_yield_ncf'])('%s excludes negative denominators but preserves losses', (id) => {
  const parsed = parseUWFile('---\nuw_version: "3.0"\n---\n');
  const decl = { id, label: 'DSCR', formula: 'noi_model.net_operating_income / debt_structure.annual_debt_service', unit: 'x', deterministic: true, model: 'decimal-core-1' } as const;
  const run = (service: number) => evaluateCalc(decl, {
    parsed, prior_results: {}, locale: 'en-US',
    overrides: { 'noi_model.net_operating_income': -1, 'debt_structure.annual_debt_service': service },
  });
  expect(run(-1).error?.code).toBe('NUM-02');
  expect(run(0).error?.code).toBe('NUM-01');
  expect(run(3).decimal).toBe('-0.3333');
});

test('an exact consumer requires the reported decimal of a numeric dependency', () => {
  const parsed = parseUWFile('---\nuw_version: "3.0"\n---\n');
  const run = (prior_decimals: Record<string, string>) => evaluateCalc({ id: 'diff', label: 'Difference',
    formula: 'reported - 9007199254740992', model: 'decimal-core-1', deterministic: true, round_to: 0 },
    { parsed, locale: 'en-US', prior_results: { reported: 9007199254740992 }, prior_decimals });
  expect(run({}).error?.code).toBe('REQ-05');
  expect(run({ reported: '9007199254740993' }).decimal).toBe('1');
  expect(run({ reported: '3' }).error?.code).toBe('REQ-05');
});
