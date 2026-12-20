import { coverageRanges, withCoverageInputs } from '../../test/coverage-inputs.js';
// Office pack tests — pack integrity + AST→Excel emitter parity.
//
// Mirrors packs.test.ts for the office asset class. The same calc-integrity
// contract holds: a single ModuleCalcDecl in OFFICE_PACK can be evaluated by
// `evaluateCalc()` AND emitted as an Excel formula that, evaluated against the
// same named-range values, produces the same number. Tested against the
// Riverside office worked example.

import { describe, it, expect } from 'vitest';
import { readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import {
  parseUWFile,
  evaluateCalc,
  OFFICE_PACK,
  quantizeDecimal,
  resolveRoundTo,
  parseExpression,
  type CalcEvaluationContext,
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

const RIVERSIDE = resolve(__dirname, '../../../../examples/Riverside-Office-Phoenix-AZ.uwx.md');

// Full dotted path → workbook-scope named range. Keys mirror the office
// field paths the pack references; values stand in for Excel named ranges.
const NAMED_RANGES = new Map<string, string>([
  ['noi_model.net_operating_income', 'noi'],
  ['noi_model.income.effective_gross_income', 'effective_gross_income'],
  ['noi_model.expenses.total_operating_expenses', 'total_operating_expenses'],
  ['valuation.purchase_price', 'purchase_price'],
      ['valuation.underwritten_value', 'underwritten_value'],
  ['debt_structure.ltv_basis', 'ltv_basis'],
  ['sources_uses.total_project_cost', 'total_project_cost'],
  ['debt_structure.loan_amount', 'loan_amount'],
  ['debt_structure.annual_debt_service', 'annual_debt_service'],
  ...coverageRanges,
  ['property.rentable_square_feet', 'rentable_square_feet'],
  ['sources_uses.equity_metrics.equity_total', 'equity_total'],
  ['dcf.annual_cash_flows.Y1.net_cash_flow_levered', 'levered_cash_flow_y1'],
  ['sources_uses.uses.total', 'total_uses'],
  ['rent_roll.occupied_sf', 'occupied_sf'],
  ['rent_roll.total_rentable_sf', 'total_rentable_sf'],
]);

describe('OFFICE_PACK', () => {
  it('declares the canonical office metrics', () => {
    const ids = (OFFICE_PACK.calculations ?? []).map((c) => c.id).sort();
    expect(ids).toEqual([
      'cap_rate',
      'cash_on_cash',
      'debt_yield_ncf',
      'debt_yield_noi',
      'dscr_ncf',
      'dscr_noi',
      'expense_ratio',
      'loan_per_sqft',
      'ltc',
      'ltv',
      'noi_per_sqft',
      'occupancy',
      'price_per_sqft',
    ]);
  });

  it('targets the office asset class', () => {
    expect(OFFICE_PACK.asset_classes).toEqual(['office']);
  });

  it('every calc has a parseable formula', () => {
    for (const c of OFFICE_PACK.calculations ?? []) {
      expect(() => parseExpression(c.formula), `${c.id} should parse`).not.toThrow();
    }
  });

  it('every calc evaluates against the Riverside fixture without error', async () => {
    const raw = await readFile(RIVERSIDE, 'utf8');
    const parsed = parseUWFile(raw);
    withCoverageInputs(parsed);
    const ctx: CalcEvaluationContext = { parsed, prior_results: {}, locale: 'en-US' };

    for (const c of OFFICE_PACK.calculations ?? []) {
      const r = evaluateCalc(c, ctx);
      expect(r.ok, `${c.id}: ${r.error?.message ?? ''}`).toBe(true);
      if (c.id === 'ltv') expect(r.value).toBeNull();
      else expect(typeof r.value).toBe('number');
    }
  });

  it('every formula path has a named range (Excel-emittable)', () => {
    for (const c of OFFICE_PACK.calculations ?? []) {
      expect(
        () => emitExcelFormula(c.formula, { namedRanges: NAMED_RANGES }),
        `${c.id} should emit`,
      ).not.toThrow();
    }
  });

  it('Riverside states gross_potential_rent as the §4.5 object, and it foots to EGI', async () => {
    const raw = await readFile(RIVERSIDE, 'utf8');
    const parsed = parseUWFile(raw);
    const noi = parsed.sections['noi_model'] as { content: Record<string, unknown> };
    const income = noi.content['income'] as Record<string, unknown>;

    // The worked example states the template shape; a scalar was never it.
    expect(income['gross_potential_rent']).toMatchObject({ value: 935000, source: 'market' });
    const gpr = (income['gross_potential_rent'] as { value: number }).value;
    expect(gpr - (income['vacancy_loss'] as number)).toBe(income['effective_gross_income']);
  });
});

describe('Office Excel emit ↔ evaluateCalc parity', () => {
  it('every office metric: Excel formula evaluated against named-range values matches evaluateCalc', async () => {
    const raw = await readFile(RIVERSIDE, 'utf8');
    const parsed = parseUWFile(raw);
    const ctx: CalcEvaluationContext = { parsed, prior_results: {}, locale: 'en-US' };

    const noi = parsed.sections['noi_model'] as { content: Record<string, unknown> };
    const valuation = parsed.sections['valuation'] as { content: Record<string, unknown> };
    const debt = parsed.sections['debt_structure'] as { content: Record<string, unknown> };
    const property = parsed.sections['property'] as { content: Record<string, unknown> };
    const sus = parsed.sections['sources_uses'] as { content: Record<string, unknown> };
    const rentRoll = parsed.sections['rent_roll'] as { content: Record<string, unknown> };

    const income = noi.content['income'] as Record<string, number>;
    const expenses = noi.content['expenses'] as Record<string, number>;
    const uses = sus.content['uses'] as Record<string, number>;

    // This parity scenario explicitly authors purchase-price in its current model.
    (parsed.sections['debt_structure'] as { content: Record<string, unknown> }).content.ltv_basis = 'purchase-price';
    const values: Record<string, number | string | null> = {
      ...withCoverageInputs(parsed),
      ltv_basis: '"purchase-price"', total_project_cost: null,
      noi: noi.content['net_operating_income'] as number,
      effective_gross_income: income['effective_gross_income']!,
      total_operating_expenses: expenses['total_operating_expenses']!,
      purchase_price: valuation.content['purchase_price'] as number,
      underwritten_value: (valuation.content['underwritten_value'] as number | undefined) ?? null,
      loan_amount: debt.content['loan_amount'] as number,
      annual_debt_service: debt.content['annual_debt_service'] as number,
      rentable_square_feet: property.content['rentable_square_feet'] as number,
      equity_total: ((parsed.sections['sources_uses'] as { content: Record<string, unknown> }).content['equity_metrics'] as Record<string, number>)['equity_total'],
      levered_cash_flow_y1: null,
      total_uses: uses['total']!,
      occupied_sf: rentRoll.content['occupied_sf'] as number,
      total_rentable_sf: rentRoll.content['total_rentable_sf'] as number,
    };

    for (const c of OFFICE_PACK.calculations ?? []) {
      const direct = evaluateCalc(c, ctx);
      expect(direct.ok, `${c.id} evaluateCalc`).toBe(true);

      let formula = emitExcelFormula(c.formula, { namedRanges: NAMED_RANGES });
      for (const [, name] of NAMED_RANGES) {
        const re = new RegExp(`\\b${name}\\b`, 'g');
        formula = formula.replace(re, String(values[name] ?? 'null'));
      }
      if (!['dscr_noi', 'dscr_ncf', 'debt_yield_noi', 'debt_yield_ncf', 'cash_on_cash', 'ltv'].includes(c.id)) expect(/^[\d.+\-*/() ]+$/.test(formula), `formula sanitized: ${formula}`).toBe(true);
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
});
