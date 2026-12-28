import { readFileSync } from 'node:fs';
import { parseUWFile, verifyCapitalStackDocument } from './index.js';
// Capital-stack verifier tests — per-tranche debt service, the closed sizing
// vocabulary, and the three-state verdict. RFC 0026 §4.24.

import { describe, expect, it } from 'vitest';
import { toBits } from './calc/pinned-fdlibm/words.js';
import {
  trancheAnnualDebtService,
  recomputeSizing,
  verifyCapitalStack,
  isDebtTranche,
  type Tranche,
  type CapitalStack,
  type CapitalStackContext,
} from './capital-stack.js';

const admissionVectors = JSON.parse(readFileSync(new URL('../../../conformance/vectors/capital-stack-admission.json', import.meta.url), 'utf8')) as { name: string; sizing?: unknown; absent?: boolean; verdict: string }[];

const senior = (): Tranche => ({ id: 'senior', class: 'senior_debt', position: 1, amount: 20_000_000, rate: 0.05, io_months: 24, amortization_months: 0, accrual: 'cash' });
const mezz = (): Tranche => ({ id: 'mezz', class: 'mezzanine_debt', position: 2, amount: 5_000_000, rate: 0.1, amortization_months: 0, accrual: 'cash' });
const prefAccrued = (): Tranche => ({ id: 'pref', class: 'preferred_equity', position: 3, amount: 3_000_000, rate: 0.09, accrual: 'accrued' });
const common = (): Tranche => ({ id: 'common', class: 'common_equity', position: 4, amount: 2_000_000 });

// NOI 2,000,000; senior IO DS 1,000,000; mezz IO DS 500,000; pref accrued (0 cash).
const ctx: CapitalStackContext = { noi: 2_000_000, total_cost: 30_000_000, total_value: 32_000_000 };

function stack(sizing: CapitalStack['sizing']): CapitalStack {
  return { tranches: [senior(), mezz(), prefAccrued(), common()], sizing };
}

describe('trancheAnnualDebtService', () => {
  it('interest-only debt is amount × rate', () => {
    expect(trancheAnnualDebtService(senior())).toBe(1_000_000);
    expect(trancheAnnualDebtService(mezz())).toBe(500_000);
  });

  it('amortizing debt is the fully-amortizing annual constant', () => {
    const t: Tranche = { id: 'a', class: 'senior_debt', position: 1, amount: 10_000_000, rate: 0.06, amortization_months: 360 };
    // 10M at 6% over 360 months ≈ $719,460.6/yr
    expect(trancheAnnualDebtService(t)).toBeCloseTo(719_460.6, 0);
  });

  it('an accrued (PIK) tranche pays no cash service', () => {
    expect(trancheAnnualDebtService(prefAccrued())).toBe(0);
    const accruedDebt: Tranche = { ...mezz(), accrual: 'accrued' };
    expect(trancheAnnualDebtService(accruedDebt)).toBe(0);
  });

  it('a cash-pay preferred contributes its current return', () => {
    const cashPref: Tranche = { ...prefAccrued(), accrual: 'cash' };
    expect(trancheAnnualDebtService(cashPref)).toBe(270_000);
  });

  it('a split preferred contributes only its cash-rate component', () => {
    const split: Tranche = {
      ...prefAccrued(),
      rate: 0.12,
      cash_rate: 0.08,
      accrued_rate: 0.04,
      accrual: 'split',
    };
    expect(trancheAnnualDebtService(split)).toBe(240_000);
  });

  it('a malformed split tranche is uncomputable rather than treated as zero', () => {
    const split: Tranche = { ...prefAccrued(), rate: 0.12, accrual: 'split', accrued_rate: 0.04 };
    expect(trancheAnnualDebtService(split)).toBeNull();
    expect(trancheAnnualDebtService({ id: 'common', class: 'common_equity', position: 4, amount: 1, accrual: 'split', cash_rate: 0.02, accrued_rate: 0.01, rate: 0.03 })).toBeNull();
  });

  it('common equity has no debt service; a rate-less debt tranche is uncomputable', () => {
    expect(trancheAnnualDebtService(common())).toBe(0);
    const noRate: Tranche = { id: 'x', class: 'mezzanine_debt', position: 2, amount: 1_000_000 };
    expect(trancheAnnualDebtService(noRate)).toBeNull();
  });
});

describe('recomputeSizing', () => {
  const tranches = [senior(), mezz(), prefAccrued(), common()];

  it('coverage over a single tranche', () => {
    expect(recomputeSizing({ id: 's', fn: 'coverage', over: 'senior', value: 0 }, tranches, ctx)).toBe(2);
  });

  it('blended_coverage excludes the accrued pref (cash-pay only)', () => {
    // through 3 includes senior + mezz cash service only; accrued pref contributes 0.
    const r = recomputeSizing({ id: 'b', fn: 'blended_coverage', through: 3, value: 0 }, tranches, ctx);
    expect(r).toBeCloseTo(2_000_000 / 1_500_000, 9);
  });

  it('a cash-pay pref DOES enter blended_coverage', () => {
    const cashPref = [senior(), mezz(), { ...prefAccrued(), accrual: 'cash' as const }, common()];
    const r = recomputeSizing({ id: 'b', fn: 'blended_coverage', through: 3, value: 0 }, cashPref, ctx);
    expect(r).toBeCloseTo(2_000_000 / 1_770_000, 9);
  });

  it('debt_yield_through counts debt balance regardless of accrual', () => {
    expect(recomputeSizing({ id: 'd', fn: 'debt_yield_through', through: 2, value: 0 }, tranches, ctx)).toBe(0.08);
    expect(recomputeSizing({ id: 'd', fn: 'debt_yield_through', through: 1, value: 0 }, tranches, ctx)).toBe(0.1);
  });

  it('weighted_cost is amount-weighted over rate-bearing tranches (common excluded)', () => {
    const r = recomputeSizing({ id: 'w', fn: 'weighted_cost', over: '*', value: 0 }, tranches, ctx);
    expect(r).toBeCloseTo(1_770_000 / 28_000_000, 9);
  });

  it('weighted_cost uses the full rate of a split preferred tranche', () => {
    const splitTranches = [senior(), mezz(), {
      ...prefAccrued(),
      rate: 0.12,
      cash_rate: 0.08,
      accrued_rate: 0.04,
      accrual: 'split' as const,
    }, common()];
    const r = recomputeSizing({ id: 'w', fn: 'weighted_cost', over: '*', value: 0 }, splitTranches, ctx);
    expect(r).toBeCloseTo(1_860_000 / 28_000_000, 9);
  });

  it('ltc/ltv divide cumulative debt balance by cost/value', () => {
    expect(recomputeSizing({ id: 'c', fn: 'ltc_through', through: 2, value: 0 }, tranches, ctx)).toBeCloseTo(25 / 30, 9);
    expect(recomputeSizing({ id: 'v', fn: 'ltv_through', through: 2, value: 0 }, tranches, ctx)).toBeCloseTo(25 / 32, 9);
  });

  it('a figure needing an absent input recomputes to null, never zero', () => {
    const noNoi: CapitalStackContext = { noi: null };
    expect(recomputeSizing({ id: 's', fn: 'coverage', over: 'senior', value: 0 }, tranches, noNoi)).toBeNull();
    const noValue: CapitalStackContext = { noi: 2_000_000 };
    expect(recomputeSizing({ id: 'v', fn: 'ltv_through', through: 2, value: 0 }, tranches, noValue)).toBeNull();
  });

  it('isDebtTranche classifies pref and common as non-debt', () => {
    expect(isDebtTranche(senior())).toBe(true);
    expect(isDebtTranche(mezz())).toBe(true);
    expect(isDebtTranche(prefAccrued())).toBe(false);
    expect(isDebtTranche(common())).toBe(false);
  });
});

describe('verifyCapitalStack', () => {
  it('a stack of correctly-stated figures is verified', () => {
    const v = verifyCapitalStack(
      stack([
        { id: 'senior_dscr', fn: 'coverage', over: 'senior', value: 2.0 },
        { id: 'combined_dscr', fn: 'blended_coverage', through: 2, value: 1.33 },
        { id: 'mezz_debt_yield', fn: 'debt_yield_through', through: 2, value: 0.08 },
        { id: 'wacc', fn: 'weighted_cost', over: '*', value: 0.0632 },
        { id: 'ltc', fn: 'ltc_through', through: 2, value: 0.8333 },
      ]),
      ctx,
    );
    expect(v.verdict).toBe('verified');
    expect(v.issues).toHaveLength(0);
    expect(v.sizing.every((s) => s.agrees)).toBe(true);
  });

  it('a disagreeing figure fails with CS-SIZING-DISAGREES', () => {
    const v = verifyCapitalStack(
      stack([{ id: 'combined_dscr', fn: 'blended_coverage', through: 2, value: 1.85 }]),
      ctx,
    );
    expect(v.verdict).toBe('failed');
    expect(v.issues[0]!.code).toBe('CS-SIZING-DISAGREES');
    expect(v.sizing[0]!.agrees).toBe(false);
  });

  it('an unevaluable figure is unverifiable, not zero', () => {
    const v = verifyCapitalStack(
      stack([{ id: 'ltv', fn: 'ltv_through', through: 2, value: 0.78 }]),
      { noi: 2_000_000 }, // no total_value
    );
    expect(v.verdict).toBe('unverifiable');
    expect(v.issues[0]!.code).toBe('CS-SIZING-UNEVALUABLE');
    expect(v.sizing[0]!.recomputed).toBeNull();
  });

  it('a failure outranks an unevaluable figure in the verdict', () => {
    const v = verifyCapitalStack(
      stack([
        { id: 'ltv', fn: 'ltv_through', through: 2, value: 0.78 }, // unevaluable (no value)
        { id: 'senior_dscr', fn: 'coverage', over: 'senior', value: 9.9 }, // wrong
      ]),
      { noi: 2_000_000 },
    );
    expect(v.verdict).toBe('failed');
  });

  it('a stack with no sizing figures is trivially verified', () => {
    expect(verifyCapitalStack({ tranches: [senior(), mezz()] }, ctx).verdict).toBe('verified');
  });
});

// Financial workflow boundary: stabilized coverage must agree with the same
// Protocol VIII.5 quantum as emitted spreadsheet ROUND, including negative NOI.
// Integer-rational oracle avoids binary64 multiplication at a decimal tie.
describe('capital-stack coverage quantization at underwriting boundaries', () => {
  const service = 1_000_000;
  const tranches: Tranche[] = [{
    id: 'senior', class: 'senior_debt', position: 1,
    amount: 10_000_000, rate: 0.1, amortization_months: 0,
  }];
  const coverageOracle = (noi: number) => {
    const n = BigInt(Math.abs(noi));
    const d = BigInt(service);
    const cents = (n * 100n * 2n + d) / (2n * d);
    return (noi < 0 ? -1 : 1) * Number(cents) / 100;
  };
  for (const [noi, incorrect] of [[-1_125_000, -1.12], [1_005_000, 1]] as const) {
    it(`verifies the correctly quantized coverage for NOI ${noi}`, () => {
      const value = coverageOracle(noi);
      const result = verifyCapitalStack({ tranches, sizing: [
        { id: 'coverage', fn: 'coverage', over: 'senior', value },
      ] }, { noi });
      expect(result.verdict).toBe('verified');
      expect(result.issues).toEqual([]);
    });
    it(`rejects the rounding-shortcut coverage for NOI ${noi}`, () => {
      const result = verifyCapitalStack({ tranches, sizing: [
        { id: 'coverage', fn: 'coverage', over: 'senior', value: incorrect },
      ] }, { noi });
      expect(result.verdict).toBe('failed');
      expect(result.issues[0]?.code).toBe('CS-SIZING-DISAGREES');
    });
  }
});

// A numerical overflow is still a failed statement, not a quantizer exception.
it('keeps nonfinite capital-stack recomputations from verifying', () => {
  const result = verifyCapitalStack({
    tranches: [{ id: 'senior', class: 'senior_debt', position: 1, amount: 1e-300, rate: 1 }],
    sizing: [{ id: 'coverage', fn: 'coverage', over: 'senior', value: 1 }],
  }, { noi: 1e300 });
  expect(result.verdict).toBe('failed');
  expect(result.issues[0]?.code).toBe('CS-SIZING-DISAGREES');
});


describe('RFC 0088 stabilized debt-service activation', () => {
  it('retains the independently demonstrated annual association and internal overflow', () => {
    const tranche: Tranche = { id: 'reference', class: 'senior_debt', position: 1,
      amount: 26_000_000, rate: 0.0625, amortization_months: 360, accrual: 'cash' };
    expect(toBits(trancheAnnualDebtService(tranche)!)).toBe('413d500daa531701');
    const tiny = { ...tranche, rate: 2 ** -53 };
    expect(trancheAnnualDebtService(tiny)).toBe(Number.POSITIVE_INFINITY);
    expect(recomputeSizing({ id: 'coverage', fn: 'coverage', over: tiny.id, value: 1 }, [tiny], { noi: 1 })).toBe(0);
  });
});

// Synthetic admission vectors shared with the independent host.
describe('complete sizing admission', () => {
  const tranches: Tranche[] = [{ id: 'senior', class: 'senior_debt', position: 1, amount: 100, rate: 1 }];
  const context = { noi: 100, total_cost: 100, total_value: 100 };
  for (const vector of admissionVectors) it(vector.name, () => {
    const report = verifyCapitalStack({ tranches, ...(vector.absent ? {} : { sizing: vector.sizing }) } as unknown as CapitalStack, context);
    expect(report.verdict).toBe(vector.verdict);
    const section = (id: string, content: unknown) => `\`\`\`json uw:section=${id}\n${JSON.stringify(content)}\n\`\`\`\n`;
    const document = [
      '---\nuw_version: "3.0"\nasset_class: multifamily\n---\n',
      section('capital_stack', { tranches, ...(vector.absent ? {} : { sizing: vector.sizing }) }),
      section('noi_model', { net_operating_income: 100 }),
      section('sources_uses', { uses: { total: 100 } }),
      section('valuation', { underwritten_value: 100 }),
    ].join('');
    expect(verifyCapitalStackDocument(parseUWFile(document), {}).status).toBe(vector.verdict);
  });
  for (const value of [Number.NaN, Number.POSITIVE_INFINITY, Number.NEGATIVE_INFINITY]) it(`refuses nonfinite ${value}`, () => {
    expect(verifyCapitalStack({ tranches, sizing: [{ id: 's', fn: 'ltc_through', through: 1, value }] }, context).verdict).toBe('unverifiable');
  });
  it('requires own identity and selectors', () => {
    const figure = Object.create({ id: 's', fn: 'ltc_through', through: 1, value: 1 });
    expect(verifyCapitalStack({ tranches, sizing: [figure] }, context).verdict).toBe('unverifiable');
  });
});
