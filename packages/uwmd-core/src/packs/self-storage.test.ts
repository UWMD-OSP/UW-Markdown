import { coverageRanges, withCoverageInputs } from '../../test/coverage-inputs.js';
// Self-storage pack tests - pack integrity + AST->Excel emitter parity.

import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  type CalcEvaluationContext,
  evaluateCalc,
  parseExpression,
  parseUWFile,
  quantizeDecimal,
  resolveRoundTo,
  SELF_STORAGE_PACK,
} from '@uwmd/verify';
import { emitExcelFormula } from './excel-emit.js';

function excelValue(formula: string): number | null {
  const expression = formula.replaceAll('<>""', '!==null').replaceAll('=""', '===null').replaceAll('""', 'null').replace(/(?<![<>=!])=(?!=)/g, '===');
  expect(/^[\d. +\-*/(),!=>nullIF]+$/.test(expression.replace(/"(actual|amortizing-constant|loan-at-close|balance-at-period)"/g, '0').replaceAll('"purchase-price"', '0').replaceAll('"underwritten-value"', '0').replaceAll('"total-project-cost"', '0')), expression).toBe(true);
  // eslint-disable-next-line no-new-func
  return new Function('IF', `return (${expression});`)(
    (test: boolean, yes: number | null, no: number | null) => test ? yes : no,
  ) as number | null;
}

const EXAMPLE = resolve(__dirname, '../../../../examples/Sonoran-Self-Storage-Peoria-AZ.uwx.md');

const NAMED_RANGES = new Map<string, string>([
  ['noi_model.net_operating_income', 'noi'],
  ['noi_model.income.effective_gross_income', 'effective_gross_income'],
  ['noi_model.income.gross_potential_rent.value', 'gross_potential_rent'],
  ['noi_model.expenses.total_operating_expenses', 'total_operating_expenses'],
  ['valuation.purchase_price', 'purchase_price'],
      ['valuation.underwritten_value', 'underwritten_value'],
  ['debt_structure.ltv_basis', 'ltv_basis'],
  ['sources_uses.total_project_cost', 'total_project_cost'],
  ['debt_structure.loan_amount', 'loan_amount'],
  ['debt_structure.annual_debt_service', 'annual_debt_service'],
  ...coverageRanges,
  ['property.net_rentable_square_feet', 'net_rentable_square_feet'],
  ['property.rentable_units', 'rentable_units'],
  ['sources_uses.equity_metrics.equity_total', 'equity_total'],
  ['dcf.annual_cash_flows.Y1.net_cash_flow_levered', 'levered_cash_flow_y1'],
  ['sources_uses.uses.total', 'total_uses'],
  ['rent_roll.occupied_units', 'occupied_units'],
  ['rent_roll.economic_occupancy_inputs.gross_potential_rent', 'economic_potential'],
  ['rent_roll.economic_occupancy_inputs.rent_collected', 'rent_collected'],
]);

/**
 * Format §4.5 states an income line either bare (`effective_gross_income`) or
 * as an object (`gross_potential_rent: { value, source, ... }`). The pack reads
 * the object's `value`; this reads the same number from either shape.
 */
function lineValue(v: unknown): number {
  if (typeof v === 'number') return v;
  return (v as { value: number }).value;
}

describe('SELF_STORAGE_PACK', () => {
  it('declares the canonical self-storage metrics', () => {
    const ids = (SELF_STORAGE_PACK.calculations ?? []).map((c) => c.id).sort();
    expect(ids).toEqual([
      'cap_rate',
      'cash_on_cash',
      'debt_yield_ncf',
      'debt_yield_noi',
      'dscr_ncf',
      'dscr_noi',
      'economic_occupancy',
      'expense_ratio',
      'loan_per_nrsf',
      'ltc',
      'ltv',
      'noi_per_nrsf',
      'physical_occupancy',
      'price_per_nrsf',
    ]);
  });

  it('targets the self_storage asset class', () => {
    expect(SELF_STORAGE_PACK.asset_classes).toEqual(['self_storage']);
  });

  it('every calc has a parseable formula and Excel-emittable paths', () => {
    for (const c of SELF_STORAGE_PACK.calculations ?? []) {
      expect(() => parseExpression(c.formula), `${c.id} should parse`).not.toThrow();
      expect(() => emitExcelFormula(c.formula, { namedRanges: NAMED_RANGES }), `${c.id} should emit`).not.toThrow();
    }
  });

  it('every metric evaluates against the Sonoran fixture and matches Excel-like evaluation', async () => {
    const raw = await readFile(EXAMPLE, 'utf8');
    const parsed = parseUWFile(raw);
    const ctx: CalcEvaluationContext = { parsed, prior_results: {}, locale: 'en-US' };

    const noi = parsed.sections['noi_model'] as { content: Record<string, unknown> };
    const valuation = parsed.sections['valuation'] as { content: Record<string, unknown> };
    const debt = parsed.sections['debt_structure'] as { content: Record<string, unknown> };
    const property = parsed.sections['property'] as { content: Record<string, unknown> };
    const sus = parsed.sections['sources_uses'] as { content: Record<string, unknown> };
    const rentRoll = parsed.sections['rent_roll'] as { content: Record<string, unknown> };
    const income = noi.content['income'] as Record<string, unknown>;
    const expenses = noi.content['expenses'] as Record<string, number>;
    const uses = sus.content['uses'] as Record<string, number>;

    // This parity scenario explicitly authors purchase-price in its current model.
    (parsed.sections['debt_structure'] as { content: Record<string, unknown> }).content.ltv_basis = 'purchase-price';
    const values: Record<string, number | string | null> = {
      ...withCoverageInputs(parsed),
      ltv_basis: '"purchase-price"', total_project_cost: null, economic_potential: null, rent_collected: null,
      noi: noi.content['net_operating_income'] as number,
      effective_gross_income: lineValue(income['effective_gross_income']),
      gross_potential_rent: lineValue(income['gross_potential_rent']),
      total_operating_expenses: expenses['total_operating_expenses']!,
      purchase_price: valuation.content['purchase_price'] as number,
      underwritten_value: (valuation.content['underwritten_value'] as number | undefined) ?? null,
      loan_amount: debt.content['loan_amount'] as number,
      annual_debt_service: debt.content['annual_debt_service'] as number,
      net_rentable_square_feet: property.content['net_rentable_square_feet'] as number,
      rentable_units: property.content['rentable_units'] as number,
      equity_total: ((parsed.sections['sources_uses'] as { content: Record<string, unknown> }).content['equity_metrics'] as Record<string, number>)['equity_total'],
      levered_cash_flow_y1: null,
      total_uses: uses['total']!,
      occupied_units: rentRoll.content['occupied_units'] as number,
    };

    for (const c of SELF_STORAGE_PACK.calculations ?? []) {
      const direct = evaluateCalc(c, ctx);
      expect(direct.ok, `${c.id}: ${direct.error?.message ?? ''}`).toBe(true);

      let formula = emitExcelFormula(c.formula, { namedRanges: NAMED_RANGES });
      for (const [, name] of NAMED_RANGES) {
        formula = formula.replace(new RegExp(`\\b${name}\\b`, 'g'), String(values[name] ?? 'null'));
      }
      if (!['dscr_noi', 'dscr_ncf', 'debt_yield_noi', 'debt_yield_ncf', 'cash_on_cash', 'ltv', 'economic_occupancy'].includes(c.id)) expect(/^[\d.+\-*/() ]+$/.test(formula), `formula sanitized: ${formula}`).toBe(true);
      // eslint-disable-next-line no-new-func
      const excelLike = excelValue(formula);
      // Excel's cell holds ROUND(expr, round_to) because the emitter wraps it
      // (§VIII.5), so the simulated result is quantized the same way. Parity is
      // then *exact* rather than approximate: one identical rounding rule on both
      // sides, which is the whole point of having a quantization boundary.
      const excelCell = excelLike === null ? null : quantizeDecimal(excelLike, resolveRoundTo(c));
      expect(excelCell, c.id).toBe(direct.value as number);
    }
  });

  it('does not substitute EGI or the NOI model potential for collected-rent evidence from the §4.5 object, not a scalar (adopter report 015)', async () => {
    const raw = await readFile(EXAMPLE, 'utf8');
    const parsed = parseUWFile(raw);
    const noi = parsed.sections['noi_model'] as { content: Record<string, unknown> };
    const income = noi.content['income'] as Record<string, unknown>;

    // The worked example states the template shape; a scalar was never it.
    expect(income['gross_potential_rent']).toMatchObject({ value: 1080000, source: 'rent_roll' });

    const decl = (SELF_STORAGE_PACK.calculations ?? []).find((c) => c.id === 'economic_occupancy')!;
    expect(decl.formula).toContain('economic_occupancy_inputs.rent_collected');
    const r = evaluateCalc(decl, { parsed, prior_results: {}, locale: 'en-US' });
    expect(r.ok, r.error?.message ?? '').toBe(true);
    expect(r.value).toBeNull();
    const withRent = (rent_collected: number) => {
      const source = (parsed.sections['rent_roll'] as { rawJson: string }).rawJson;
      const economic_occupancy_inputs = { rent_collected, gross_potential_rent: 100000 };
      return parseUWFile(raw.replace(source, JSON.stringify({ ...JSON.parse(source), economic_occupancy_inputs })));
    };
    expect(evaluateCalc(decl, { parsed: withRent(75000), prior_results: {}, locale: 'en-US' }).value).toBe(0.75);
    const excel = emitExcelFormula(decl.formula, { namedRanges: NAMED_RANGES }).replaceAll('economic_potential', '100000').replaceAll('rent_collected', '75000');
    expect(excelValue(excel)).toBe(0.75);
    expect(evaluateCalc(decl, { parsed: withRent(0), prior_results: {}, locale: 'en-US' }).value).toBe(0);
  });
});
