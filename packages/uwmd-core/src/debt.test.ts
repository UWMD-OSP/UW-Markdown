import { describe, it, expect } from 'vitest';
import { deriveDebt } from './debt.js';

function field(d: ReturnType<typeof deriveDebt>, path: string): number | undefined {
  return d.fields.find((f) => f.path === path)?.value;
}

describe('deriveDebt — amortizing', () => {
  it('also quotes actual service for explicitly immediate amortization', () => {
    const terms = { loan_amount: 1_000_000, interest_rate: 0.06, amortization_years: 30 };
    expect(field(deriveDebt({ ...terms, io_period_months: 0 }), 'annual_debt_service')).toBe(71946.06);
    expect(field(deriveDebt({ ...terms, io_period_months: 12 }), 'annual_debt_service')).toBeUndefined();
  });

  it('quantizes each output once, not the monthly input to annual service', () => {
    // 13,000,000 × (.065/12) / (1 − (1 + .065/12)^−360) = 82,168.843054…
    const d = deriveDebt({ loan_amount: 13_000_000, interest_rate: 0.065, amortization_years: 30 });
    expect(field(d, 'monthly_debt_service')).toBe(82_168.84);
    expect(field(d, 'amortizing_sizing_annual_debt_service')).toBe(986_026.12);
  });

  it('foots monthly and annual debt service from the mortgage payment', () => {
    // $1,000,000 at 6.00% over 30 years: monthly pmt = 5,995.505251…
    const d = deriveDebt({ loan_amount: 1_000_000, interest_rate: 0.06, amortization_years: 30 });
    expect(d.interestOnly).toBe(false);
    expect(field(d, 'annual_debt_service')).toBeUndefined();
    expect(field(d, 'monthly_debt_service')).toBe(5995.51);
    expect(field(d, 'amortizing_sizing_annual_debt_service')).toBe(71946.06);
  });

  it('does not round-trip monthly PMT through annual service at a half cent', () => {
    // 63 / 360 = 0.175, but multiplying by 12 then dividing gives 0.17499999999999996.
    const d = deriveDebt({ loan_amount: 63, interest_rate: 0, amortization_years: 30 });
    expect(field(d, 'monthly_debt_service')).toBe(0.18);
    expect(field(d, 'amortizing_sizing_annual_debt_service')).toBe(2.10);
  });

  it('matches the calc-engine pmt convention (rate 0 → pv/n)', () => {
    const d = deriveDebt({ loan_amount: 360_000, interest_rate: 0, amortization_years: 30 });
    // n = 360 periods, rate 0 → 360000 / 360 = 1000/month.
    expect(field(d, 'monthly_debt_service')).toBe(1000);
    expect(field(d, 'amortizing_sizing_annual_debt_service')).toBe(12000);
  });
});

describe('deriveDebt — interest-only', () => {
  it('foots debt service as loan × rate when amortization is interest_only', () => {
    // Riverside office bridge loan: $3,250,000 at 9.00% IO → $292,500/yr.
    const d = deriveDebt({
      loan_amount: 3_250_000,
      all_in_rate_at_close: 0.09,
      amortization: 'interest_only',
    });
    expect(d.interestOnly).toBe(true);
    expect(field(d, 'annual_debt_service')).toBe(292500);
    expect(field(d, 'monthly_debt_service')).toBe(24375);
  });

  it('treats a missing/zero amortization term as interest-only', () => {
    const d = deriveDebt({ loan_amount: 1_000_000, interest_rate: 0.05 });
    expect(d.interestOnly).toBe(true);
    expect(field(d, 'annual_debt_service')).toBe(50000);
  });
});

describe('deriveDebt — rate-key tolerance & empty', () => {
  it('refuses conflicting rates without writing either payment', () => {
    const d = deriveDebt({ loan_amount: 1_000_000, interest_rate: 0, interest_rate_at_close: 0.05 });
    expect(d.fields).toEqual([]);
    expect(d.issue).toEqual({ reason: 'ambiguous_rate', keys: ['interest_rate', 'interest_rate_at_close'] });
  });

  it('does not flag a matching numeric string alongside a numeric rate', () => {
    const d = deriveDebt({ loan_amount: 100, interest_rate: '0.05', note_rate_at_close: 0.05 });
    expect(d.issue).toBeUndefined();
    expect(field(d, 'annual_debt_service')).toBe(5);
  });

  it('accepts matching rates and rounds IO half cents away from zero', () => {
    const d = deriveDebt({ loan_amount: 101, interest_rate: 0.125, all_in_rate_at_close: 0.125 });
    expect(d.issue).toBeUndefined();
    expect(field(d, 'annual_debt_service')).toBe(12.63);
    expect(field(d, 'monthly_debt_service')).toBe(1.05);
  });

  it('reads a single stated rate', () => {
    const d = deriveDebt({ loan_amount: 1_000_000, note_rate_at_close: 0.05 });
    expect(field(d, 'annual_debt_service')).toBe(50000);
  });

  it('foots nothing without a loan amount or rate', () => {
    expect(deriveDebt({ loan_amount: 1_000_000 }).fields.find((f) => f.path === 'annual_debt_service')).toBeUndefined();
    expect(deriveDebt({ interest_rate: 0.05 }).fields).toHaveLength(0);
    expect(deriveDebt({}).fields).toHaveLength(0);
  });
});
