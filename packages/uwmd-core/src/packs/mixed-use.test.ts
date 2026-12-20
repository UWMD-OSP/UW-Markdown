// Mixed-use pack tests — pack integrity, the deliberate property-denominator
// omissions, per-component NOI shares, allocation-gated intensives, and
// AST→Excel emitter parity. RFC 0019.

import { describe, expect, it } from 'vitest';
import {
  type CalcEvaluationContext,
  type ModuleCalcDecl,
  evaluateCalc,
  parseExpression,
  parseUWFile,
  quantizeDecimal,
  resolveRoundTo,
  MIXED_USE_PACK,
} from '@uwmd/verify';
import { buildMeta } from '../runner.js';
import { emitExcelFormula } from './excel-emit.js';

function excelValue(formula: string): number | null {
  const expression = formula.replaceAll('<>""', '!==null').replaceAll('=""', '===null').replaceAll('""', 'null').replace(/(?<![<>=!])=(?!=)/g, '===');
  expect(/^[\d. +\-*/(),!=>nullIF]+$/.test(expression.replace(/"(actual|amortizing-constant|loan-at-close|balance-at-period)"/g, '0').replaceAll('"purchase-price"', '0').replaceAll('"underwritten-value"', '0').replaceAll('"total-project-cost"', '0')), expression).toBe(true);
  // eslint-disable-next-line no-new-func
  return new Function('IF', `return (${expression});`)(
    (test: boolean, yes: number | null, no: number | null) => test ? yes : no,
  ) as number | null;
}

const CALCS = MIXED_USE_PACK.calculations ?? [];
const byId = (id: string): ModuleCalcDecl => {
  const c = CALCS.find((x) => x.id === id);
  if (!c) throw new Error(`no calc ${id}`);
  return c;
};

// Standard block-provenance envelope so parseUWFile accepts each section.
function block(id: string, content: Record<string, unknown>): string {
  const meta = buildMeta(id, 1, { source: 'manual', actor: 'test-fixture', confidence: 'high', timestamp: '2026-08-18T00:00:00Z' });
  return [
    `## ${id} {#${id}}`,
    '',
    `\`\`\`json uw:section=${id} source=manual ts=2026-08-18T00:00:00Z v=1 confidence=high`,
    JSON.stringify({ _meta: meta, ...content }, null, 2),
    '```',
    '',
  ].join('\n');
}

// An apartments-over-retail-over-hotel property. Three of the eight admissible
// component classes are present; the other five are absent (→ their metrics are
// null). Component NOIs sum to the property NOI, and allocations sum to 1.0.
function fixture(opts: { multifamilyAllocation?: number | null } = {}): string {
  const mfAlloc = opts.multifamilyAllocation === undefined ? 0.55 : opts.multifamilyAllocation;
  const multifamily: Record<string, unknown> = {
    component_class: 'multifamily',
    effective_gross_income: 2_180_000,
    operating_expenses: 880_000,
    net_operating_income: 1_300_000,
    total_units: 120,
    nra_sqft: 96_000,
  };
  if (mfAlloc !== null) multifamily['allocation_pct'] = mfAlloc;

  return [
    '---',
    "uw_version: \"3.0\"",
    'deal_id: "uw_2026_mixed_001"',
    'deal_name: "Cactus Corners Mixed-Use — Tempe, AZ"',
    'currency_code: USD',
    'conventions:',
    '  dscr_debt_service: actual',
    '  debt_yield_income: noi',
    '  debt_yield_balance: loan-at-close',
    'asset_class: "mixed_use"',
    'deal_stage: "full_underwrite"',
    '---',
    '',
    '# Cactus Corners Mixed-Use',
    '',
    block('valuation', { purchase_price: 40_000_000 }),
    block('debt_structure', { loan_amount: 26_000_000, annual_debt_service: 1_900_000 }),
    block('sources_uses', { equity_metrics: { equity_total: 14_000_000 } }),
    block('noi_model', { net_operating_income: 2_572_000, net_cash_flow: 2_400_000 }),
    block('components', {
      multifamily,
      retail: {
        component_class: 'retail',
        effective_gross_income: 520_000,
        operating_expenses: 148_000,
        net_operating_income: 372_000,
        nra_sqft: 18_000,
        allocation_pct: 0.15,
      },
      hospitality: {
        component_class: 'hospitality',
        effective_gross_income: 6_900_000,
        operating_expenses: 6_000_000,
        net_operating_income: 900_000,
        gross_operating_profit: 1_400_000,
        allocation_pct: 0.3,
      },
    }),
  ].join('\n');
}

// Every input path across all 21 metrics → a named-range identifier (dots → _),
// so emitExcelFormula can emit every formula and the parity substitution is a
// plain word-boundary replace.
const ALL_PATHS = [
  'components.data_center.net_operating_income', 'components.data_center.allocation_pct', 'components.data_center.critical_it_load_kw',
  'components.manufactured_housing.net_operating_income', 'components.manufactured_housing.allocation_pct', 'components.manufactured_housing.total_sites',
  'noi_model.net_operating_income',
  'valuation.purchase_price',
  'valuation.underwritten_value',
  'debt_structure.ltv_basis',
  'sources_uses.total_project_cost',
  'debt_structure.loan_amount',
  'debt_structure.annual_debt_service',
  'debt_structure.amortizing_sizing_annual_debt_service',
  'debt_structure.opening_balance',
  'noi_model.net_cash_flow',
  'conventions.dscr_debt_service',
  'conventions.debt_yield_balance',
  'sources_uses.equity_metrics.equity_total',
  'dcf.annual_cash_flows.Y1.net_cash_flow_levered',
  'components.multifamily.net_operating_income',
  'components.retail.net_operating_income',
  'components.office.net_operating_income',
  'components.industrial.net_operating_income',
  'components.self_storage.net_operating_income',
  'components.hospitality.net_operating_income',
  'components.senior_housing.net_operating_income',
  'components.student_housing.net_operating_income',
  'components.multifamily.allocation_pct',
  'components.multifamily.total_units',
  'components.retail.allocation_pct',
  'components.retail.nra_sqft',
  'components.office.allocation_pct',
  'components.office.nra_sqft',
  'components.industrial.allocation_pct',
  'components.industrial.nra_sqft',
  'components.self_storage.allocation_pct',
  'components.self_storage.nra_sqft',
  'components.student_housing.allocation_pct',
  'components.student_housing.total_beds',
  'components.hospitality.gross_operating_profit',
  'components.senior_housing.total_labor_expense',
];
const NAMED_RANGES = new Map<string, string>(ALL_PATHS.map((p) => [p, p.replace(/\./g, '_')]));

// Values only for the paths the *present* components supply, keyed by the
// sanitized named-range identifier.
const VALUES: Record<string, number | string | null> = {
  conventions_dscr_debt_service: '"actual"', conventions_debt_yield_balance: '"loan-at-close"',
  debt_structure_amortizing_sizing_annual_debt_service: null, debt_structure_opening_balance: null,
  noi_model_net_cash_flow: 2_400_000,
  debt_structure_ltv_basis: null, sources_uses_total_project_cost: null,
  noi_model_net_operating_income: 2_572_000,
  valuation_purchase_price: 40_000_000,
  valuation_underwritten_value: null,
  debt_structure_loan_amount: 26_000_000,
  debt_structure_annual_debt_service: 1_900_000,
  sources_uses_equity_metrics_equity_total: 14_000_000,
  dcf_annual_cash_flows_Y1_net_cash_flow_levered: null,
  components_multifamily_net_operating_income: 1_300_000,
  components_retail_net_operating_income: 372_000,
  components_hospitality_net_operating_income: 900_000,
  components_multifamily_allocation_pct: 0.55,
  components_multifamily_total_units: 120,
  components_retail_allocation_pct: 0.15,
  components_retail_nra_sqft: 18_000,
  components_hospitality_gross_operating_profit: 1_400_000,
};

// Metrics the fixture's present components make non-null — the ones to parity-check.
const PRESENT_METRIC_IDS = [
  'cap_rate',
  'dscr_noi', 'dscr_ncf',
  'debt_yield_noi', 'debt_yield_ncf',
  'cash_on_cash',
  'multifamily_noi_share',
  'retail_noi_share',
  'hospitality_noi_share',
  'multifamily_price_per_unit',
  'retail_price_psf',
  'hospitality_gross_operating_profit',
];

describe('MIXED_USE_PACK', () => {
  it('declares the canonical mixed-use metrics', () => {
    const ids = CALCS.map((c) => c.id).sort();
    expect(ids).toEqual([
      'cap_rate',
      'cash_on_cash',
      'data_center_noi_share',
      'data_center_price_per_kw',
      'debt_yield_ncf',
      'debt_yield_noi',
      'dscr_ncf',
      'dscr_noi',
      'hospitality_gross_operating_profit',
      'hospitality_noi_share',
      'industrial_noi_share',
      'industrial_price_psf',
      'ltv',
      'manufactured_housing_noi_share',
      'manufactured_housing_price_per_site',
      'multifamily_noi_share',
      'multifamily_price_per_unit',
      'office_noi_share',
      'office_price_psf',
      'retail_noi_share',
      'retail_price_psf',
      'self_storage_noi_share',
      'self_storage_price_psf',
      'senior_housing_noi_share',
      'senior_housing_total_labor_expense',
      'student_housing_noi_share',
      'student_housing_price_per_bed',
    ]);
  });

  it('targets the mixed_use asset class', () => {
    expect(MIXED_USE_PACK.asset_classes).toEqual(['mixed_use']);
  });

  it('every calc is deterministic', () => {
    for (const c of CALCS) expect(c.deterministic, c.id).toBe(true);
  });

  // The point of this pack (RFC 0019 §4). A mixed-use property is not all
  // residential, so a property-level price/unit or loan/unit is the misleading
  // "number that looks like a metric" this design exists to eliminate; and there
  // is no honest blended market cap rate. No metric may read a property-level
  // denominator — every use-level intensive divides a component subtotal instead.
  it('deliberately omits property price/unit, loan/unit, and any blended cap rate', () => {
    const ids = new Set(CALCS.map((c) => c.id));
    expect(ids.has('price_per_unit')).toBe(false);
    expect(ids.has('loan_per_unit')).toBe(false);
    expect(ids.has('loan_per_sqft')).toBe(false);
    expect(ids.has('blended_cap_rate')).toBe(false);
    for (const c of CALCS) {
      expect(c.formula, `${c.id} must not read a property-level denominator`).not.toContain(
        'property.',
      );
    }
  });

  it('every calc has a parseable formula and Excel-emittable paths', () => {
    for (const c of CALCS) {
      expect(() => parseExpression(c.formula), `${c.id} should parse`).not.toThrow();
      expect(
        () => emitExcelFormula(c.formula, { namedRanges: NAMED_RANGES }),
        `${c.id} should emit`,
      ).not.toThrow();
    }
  });

  it('present-component metrics evaluate and match Excel-like evaluation exactly', () => {
    const parsed = parseUWFile(fixture());
    const ctx: CalcEvaluationContext = { parsed, prior_results: {}, locale: 'en-US' };

    for (const id of PRESENT_METRIC_IDS) {
      const c = byId(id);
      const direct = evaluateCalc(c, ctx);
      expect(direct.ok, `${id}: ${direct.error?.message ?? ''}`).toBe(true);
      expect(direct.value, `${id} should be non-null in the fixture`).not.toBeNull();

      let formula = emitExcelFormula(c.formula, { namedRanges: NAMED_RANGES });
      for (const [, name] of NAMED_RANGES) {
        if (VALUES[name] === undefined) continue;
        formula = formula.replace(new RegExp(`\\b${name}\\b`, 'g'), String(VALUES[name] ?? 'null'));
      }
      if (!['dscr_noi', 'dscr_ncf', 'debt_yield_noi', 'debt_yield_ncf', 'cash_on_cash', 'ltv'].includes(id)) expect(/^[\d.+\-*/() ]+$/.test(formula), `formula sanitized: ${formula}`).toBe(true);
      // eslint-disable-next-line no-new-func
      const excelLike = excelValue(formula)!;
      const excelCell = quantizeDecimal(excelLike, resolveRoundTo(c));
      expect(excelCell, id).toBe(direct.value as number);
    }
  });

  it('metrics for absent component classes evaluate to null, not zero or error', () => {
    const parsed = parseUWFile(fixture());
    const ctx: CalcEvaluationContext = { parsed, prior_results: {}, locale: 'en-US' };
    for (const id of [
      'office_noi_share',
      'industrial_noi_share',
      'self_storage_price_psf',
      'student_housing_price_per_bed',
      'senior_housing_total_labor_expense',
    ]) {
      const direct = evaluateCalc(byId(id), ctx);
      expect(direct.value, `${id} should be null for an absent component`).toBeNull();
    }
  });

  it('a use-level intensive is null without allocation_pct, never an area-share guess', () => {
    const withAlloc = parseUWFile(fixture({ multifamilyAllocation: 0.55 }));
    const withoutAlloc = parseUWFile(fixture({ multifamilyAllocation: null }));
    const metric = byId('multifamily_price_per_unit');

    const on = evaluateCalc(metric, { parsed: withAlloc, prior_results: {}, locale: 'en-US' });
    expect(on.value, 'with allocation the metric is present').not.toBeNull();

    const off = evaluateCalc(metric, { parsed: withoutAlloc, prior_results: {}, locale: 'en-US' });
    expect(off.value, 'without allocation the metric is null').toBeNull();
  });

  it('the fixture foots: property NOI equals the sum of component NOIs (CC-12)', () => {
    const parsed = parseUWFile(fixture());
    const noi = parsed.sections['noi_model'] as { content: Record<string, unknown> };
    const comps = parsed.sections['components'] as {
      content: Record<string, { net_operating_income: number }>;
    };
    const sum =
      comps.content['multifamily']!.net_operating_income +
      comps.content['retail']!.net_operating_income +
      comps.content['hospitality']!.net_operating_income;
    expect(sum).toBe(noi.content['net_operating_income']);
  });
});
