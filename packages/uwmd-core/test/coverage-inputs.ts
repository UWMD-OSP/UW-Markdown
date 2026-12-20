import { bindRecordDecimal } from '@uwmd/verify';
import type { ParsedUWFile, UWBlock } from '@uwmd/verify';

export const coverageRanges = new Map([
  ['conventions.dscr_debt_service', 'dscr_debt_service'],
  ['conventions.debt_yield_balance', 'debt_yield_balance'],
  ['debt_structure.amortizing_sizing_annual_debt_service', 'amortizing_sizing_annual_debt_service'],
  ['debt_structure.opening_balance', 'opening_balance'],
  ['noi_model.net_cash_flow', 'net_cash_flow'],
]);

// Supply independent inputs for the parity scenario, including an NCF quote.
// These examples need not elect a sizing convention in their source records.
export function withCoverageInputs(parsed: ParsedUWFile) {
  parsed.frontmatter.conventions = { dscr_debt_service: 'actual', debt_yield_income: 'noi', debt_yield_balance: 'loan-at-close' };
  (parsed.sections.noi_model as UWBlock).content.net_cash_flow = 123_000;
  bindRecordDecimal((parsed.sections.noi_model as UWBlock).content, 'net_cash_flow', '123000');
  return {
    dscr_debt_service: '"actual"', debt_yield_balance: '"loan-at-close"',
    net_cash_flow: 123_000, opening_balance: null, amortizing_sizing_annual_debt_service: null,
  };
}
