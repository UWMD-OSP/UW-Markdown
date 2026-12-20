import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { describe, expect, it } from 'vitest';
import { ASSET_CLASSES } from '../types.js';
import { SIZE_INTENSIVES, type MetricDictionary } from '../protocol.js';
import { getExprDependencies } from '../calc/dependencies.js';
import { parseExpression } from '../calc/parser.js';
import { evaluateCalc } from '../calc/index.js';
import { parseUWFile } from '../parser.js';
import { resolveRoundTo } from '../calc/quantize.js';
import { sizeDenominators } from '../metric-verification.js';
import { getPackForAssetClass } from './index.js';

const readJson = (path: string) => JSON.parse(readFileSync(fileURLToPath(new URL(path, import.meta.url)), 'utf8'));
const dictionary: MetricDictionary = readJson('../../../../spec/metrics/builtin.json');
const schema = readJson('../../../../spec/schemas/metric-dictionary.schema.json');
const validate = new Ajv2020({ strict: true, allErrors: true }).compile(schema);

function extractedCalculations(): Omit<MetricDictionary['calculations'][number], 'minimum_stated_decimals'>[] {
  return ASSET_CLASSES.flatMap(assetClass => {
    const pack = getPackForAssetClass(assetClass);
    expect(pack, assetClass).not.toBeNull();
    return (pack!.calculations ?? []).map(c => ({
      id: c.id, label: c.label!, asset_classes: [assetClass], formula: c.formula,
      input_paths: getExprDependencies(parseExpression(c.formula)), unit: c.unit!,
      model: c.model as 'decimal-core-1', ...(c.unit === '$' ? {} : { round_to: resolveRoundTo(c) }), section_roles: c.section_roles ?? {},
      // RFC 0100: a per-size metric is positive_size_denominator.
      null_semantics: sizeDenominators(c.formula, [assetClass]).length > 0 ? 'positive_size_denominator' as const : 'expression' as const,
      deterministic: c.deterministic as true,
    }));
  });
}

const sorted = <T extends { id: string; asset_classes: readonly string[] }>(rows: readonly T[]) =>
  [...rows].sort((a, b) => `${a.asset_classes}:${a.id}`.localeCompare(`${b.asset_classes}:${b.id}`));

function unique(rows: readonly { id: string; asset_classes: readonly string[] }[]) {
  const keys = rows.flatMap(row => row.asset_classes.map(c => `${c}:${row.id}`));
  expect(new Set(keys).size).toBe(keys.length);
}

describe('normative metric dictionary parity', () => {
  it('validates the dictionary and refuses malformed entries', () => {
    expect(validate(dictionary), JSON.stringify(validate.errors)).toBe(true);
    const missingPrecision = structuredClone(dictionary) as unknown as { calculations: Record<string, unknown>[] };
    delete missingPrecision.calculations[0].round_to;
    expect(validate(missingPrecision)).toBe(false);
    const missingMinimum = structuredClone(dictionary) as unknown as { calculations: Record<string, unknown>[] };
    delete missingMinimum.calculations[0].minimum_stated_decimals;
    expect(validate(missingMinimum)).toBe(false);
    const negativeMinimum = structuredClone(dictionary) as unknown as { calculations: { minimum_stated_decimals: number }[] };
    negativeMinimum.calculations[0].minimum_stated_decimals = -1;
    expect(validate(negativeMinimum)).toBe(false);
    for (let ceiling = 0; ceiling <= 12; ceiling++) {
      const aboveCeiling = structuredClone(dictionary) as unknown as { calculations: { minimum_stated_decimals: number; round_to: number }[] };
      aboveCeiling.calculations[0].round_to = ceiling;
      aboveCeiling.calculations[0].minimum_stated_decimals = ceiling + 1;
      expect(validate(aboveCeiling)).toBe(false);
    }
    const roundedSize = structuredClone(dictionary) as unknown as { size_intensives: Record<string, unknown>[] };
    roundedSize.size_intensives[0].round_to = 6;
    expect(validate(roundedSize)).toBe(false);
    const unknownNullRule = structuredClone(dictionary) as unknown as { calculations: Record<string, unknown>[] };
    unknownNullRule.calculations[0].null_semantics = 'missing_is_zero';
    expect(validate(unknownNullRule)).toBe(false);
  });

  it('pins every minimum to the RFC 0079 Decisions policy', () => {
    for (const m of dictionary.calculations) {
      const minimum = ['cap_rate', 'debt_yield_noi', 'debt_yield_ncf', 'cash_on_cash'].includes(m.id) ? 3
        : ['%', 'x'].includes(m.unit) || /sqft|psf|nrsf/.test(m.id) ? 2 : 0;
      expect(m.minimum_stated_decimals, `${m.asset_classes}:${m.id}`).toBe(minimum);
    }
    for (const m of dictionary.size_intensives) expect(m.minimum_stated_decimals).toBe(0);
  });

  it('matches every calculation in every builtin pack in both directions', () => {
    for (const m of dictionary.calculations) {
      const decl = getPackForAssetClass(m.asset_classes[0]!)!.calculations!.find(c => c.id === m.id)!;
      expect(decl.model).toBe('decimal-core-1');
      if (m.unit === '$') {
        expect(m.round_to).toBeUndefined();
        expect(decl.round_to).toBeUndefined();
      } else {
        expect(m.minimum_stated_decimals).toBeLessThanOrEqual(m.round_to!);
        expect(m.round_to).toBe(resolveRoundTo(decl));
      }
      for (const [currency, scale] of [['JPY', 0], ['USD', 2], ['KWD', 3]] as const) {
        const parsed = parseUWFile(`---\nuw_version: "3.0"\ncurrency_code: ${currency}\n---\n`);
        expect(evaluateCalc(m, { parsed, prior_results: {}, locale: 'en-US' }).round_to).toBe(m.round_to ?? scale);
      }
    }
    unique(dictionary.calculations);
    // Minimum statement precision and citations are dictionary metadata.
    // Both are schema-checked above.
    // Equality includes formula text, every potential input path, labels, units,
    // effective rounding, role selection and deterministic/null contracts.
    expect(sorted(dictionary.calculations.map(({ minimum_stated_decimals: _minimum, citations: _citations, ...definition }) => definition))).toEqual(sorted(extractedCalculations()));
    expect(new Set(dictionary.calculations.flatMap(c => c.asset_classes))).toEqual(new Set(ASSET_CLASSES));
  });

  it('matches every primary-size registry row and its secondary fields in both directions', () => {
    unique(dictionary.size_intensives);
    const expected = Object.entries(SIZE_INTENSIVES).map(([assetClass, size]) => ({
      id: size.path, label: size.label, asset_classes: [assetClass],
      formula: `property.${size.path}`, input_paths: [`property.${size.path}`],
      unit: size.unit, round_to: null, minimum_stated_decimals: 0, section_roles: {},
      null_semantics: 'finite_stated_number', path: size.path, secondary: size.secondary,
    }));
    expect(sorted(dictionary.size_intensives)).toEqual(sorted(expected));
    expect(dictionary.size_intensives.some(s => s.asset_classes.includes('mixed_use'))).toBe(false);
  });
});

it('publishes four cited RFC 0138 cards for each income class only', () => {
  for (const cls of ASSET_CLASSES) {
    const cards = dictionary.calculations.filter(c => c.asset_classes.includes(cls) && /^(dscr|debt_yield)/.test(c.id));
    expect(cards.map(c => c.id)).toEqual(cls === 'land' ? [] : ['dscr_noi', 'dscr_ncf', 'debt_yield_noi', 'debt_yield_ncf']);
    for (const card of cards) expect(card).toMatchObject({ citations: expect.arrayContaining(['RFC 0092', 'RFC 0138']) });
  }
});

it('rejects missing coverage citations and crossed array selectors', () => {
  const bad = readJson('../../../../spec/metrics/builtin.json');
  bad.statement_bindings.array_entries.dscr_ncf.selector = 'balance';
  expect(validate(bad)).toBe(false);
  bad.statement_bindings.array_entries.dscr_ncf.selector = 'dscr_debt_service';
  delete bad.calculations.find((card: { id: string }) => card.id === 'dscr_noi').citations;
  expect(validate(bad)).toBe(false);
});

it('uses only the elected denominator in each income pack (RFC 0138 worked pairs)', () => {
  const parsed = parseUWFile('---\nuw_version: "3.0"\n---\n');
  const inputs = {
    'noi_model.net_operating_income': 1400000,
    'noi_model.net_cash_flow': 1350000,
    'debt_structure.annual_debt_service': 1000000,
    'debt_structure.amortizing_sizing_annual_debt_service': 1200000,
    'debt_structure.loan_amount': 10000000,
    'debt_structure.opening_balance': 9000000,
  };
  for (const cls of ASSET_CLASSES.filter(cls => cls !== 'land')) {
    const pack = getPackForAssetClass(cls)!;
    const check = (id: string, choices: Record<string, string>) => {
      const card = pack.calculations!.find(c => c.id === id)!;
      return evaluateCalc(card, { parsed, prior_results: {}, locale: 'en-US', overrides: { ...inputs, ...choices } });
    };
    expect(check('dscr_noi', { 'conventions.dscr_debt_service': 'actual' }).value).toBe(1.4);
    expect(check('dscr_ncf', { 'conventions.dscr_debt_service': 'actual' }).value).toBe(1.35);
    expect(check('dscr_ncf', { 'conventions.dscr_debt_service': 'amortizing-constant' }).value).toBe(1.125);
    expect(check('debt_yield_noi', { 'conventions.debt_yield_balance': 'loan-at-close' }).value).toBe(0.14);
    expect(check('debt_yield_ncf', { 'conventions.debt_yield_balance': 'loan-at-close' }).value).toBe(0.135);
    expect(check('debt_yield_ncf', { 'conventions.debt_yield_balance': 'balance-at-period' }).value).toBe(0.15);
    expect(check('dscr_noi', {})).toMatchObject({ ok: true, value: null });
    expect(check('debt_yield_ncf', {})).toMatchObject({ ok: true, value: null });
  }
});
