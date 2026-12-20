// Deterministic debt-service footing — the loan terms (amount, rate, amortization,
// IO) are the inputs; monthly and annual debt service foot from them. Same role
// for the debt_structure section that deriveRentRoll / deriveOperatingStatement
// play for their sections: one source of truth so the editor, CLI, and Excel
// converter never disagree (invariant #4).
//
// This is plain deterministic arithmetic — the standard mortgage payment formula,
// not AI math (invariant #1). Use the verifier's stabilized annual constant;
// an initial IO period is not a year-one schedule. Quantize each result to
// cents independently, never using a displayed payment as an input.

import { quantizeDecimal, trancheAnnualDebtService } from '@uwmd/verify';
import { numOrNull, type DerivedField } from './derived.js';

type Row = Record<string, unknown>;

const num = numOrNull;

export interface DebtDerivation {
  fields: DerivedField[];
  /** No payments are derived when these stated rates disagree. */
  issue?: { reason: 'ambiguous_rate'; keys: string[] };
  /** True when the loan is interest-only (no amortizing payment). */
  interestOnly: boolean;
}

const RATE_KEYS = [
  'interest_rate',
  'all_in_rate_at_close',
  'note_rate_at_close',
  'interest_rate_at_close',
];
const AMORT_KEYS = ['amortization_years', 'amortization_period_years'];

function amortizationMonths(content: Row): number {
  const amortStr = content['amortization'];
  if (typeof amortStr === 'string' && amortStr.toLowerCase().replace(/[\s-]/g, '_') === 'interest_only') {
    return 0;
  }
  for (const key of AMORT_KEYS) {
    const years = num(content[key]);
    if (years != null) return Math.max(0, years) * 12;
  }
  return 0;
}

/** Foot a debt_structure content block. Pure: never mutates `content`. */
export function deriveDebt(content: Row): DebtDerivation {
  const fields: DerivedField[] = [];
  const loan = num(content['loan_amount']);
  const months = amortizationMonths(content);
  const interestOnly = months === 0;
  const keys = RATE_KEYS.filter((key) => num(content[key]) != null);
  const rate = keys.length ? num(content[keys[0]!]) : null;
  if (keys.some((key) => num(content[key]) !== rate)) {
    return { fields, interestOnly, issue: { reason: 'ambiguous_rate', keys } };
  }

  if (loan == null || rate == null) {
    return { fields, interestOnly };
  }

  const { monthly, annual } = trancheAnnualDebtService.payments(loan, rate, months);
  // The shared section collector rounds currency to whole dollars.
  function payment(path: string, label: string, value: number) {
    if (Number.isFinite(value)) fields.push({ path, label, kind: 'currency', value: quantizeDecimal(value, 2) });
  }
  payment('monthly_debt_service', 'Monthly Debt Service', monthly);
  // A level mortgage payment cannot establish contractual service during IO.
  if (interestOnly || content.io_period_months === 0) payment('annual_debt_service', 'Annual Debt Service', annual);
  if (!interestOnly) payment('amortizing_sizing_annual_debt_service', 'Amortizing Sizing Annual Debt Service', annual);
  return { fields, interestOnly };
}
