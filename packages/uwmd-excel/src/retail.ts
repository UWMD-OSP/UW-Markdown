// Retail workbook layout.
//
// Layout-only; derived-metric formulas come from RETAIL_PACK in @uwmd/core via
// the shared engine. Retail sizes by gross leasable area. EGI nets base rent
// less vacancy plus NNN expense reimbursements, percentage rent, and other
// income (matching the retail noi_model). The expense_reimbursements line is
// named so the `expense_recovery_ratio` metric can reference it.

import { RETAIL_PACK } from '@uwmd/core';
import { coverageInputs, sizeNamedInputs } from './layout.js';
import type { WorkbookLayout, IncomeLine, ExpenseLine, NamedInput } from './layout.js';

const incomeLines: readonly IncomeLine[] = [
  { label: 'Base Rent', path: 'base_rent' },
  { label: '(Less) Vacancy & Credit Loss', path: 'vacancy_credit_loss', sign: -1 },
  { label: 'Expense Reimbursements', path: 'expense_reimbursements', name: 'expense_reimbursements' },
  { label: 'Percentage Rent', path: 'percentage_rent' },
  { label: 'Other Income', path: 'other_income' },
];

const expenseLines: readonly ExpenseLine[] = [
  { label: 'Real Estate Taxes', path: 'property_taxes' },
  { label: 'Insurance', path: 'insurance.value' },
  { label: 'CAM', path: 'cam' },
  { label: 'Utilities', path: 'utilities.value' },
  { label: 'Repairs & Maintenance', path: 'repairs_maintenance.value' },
  { label: 'Management Fee', path: 'management_fee' },
  { label: 'General & Administrative', path: 'general_admin' },
];

const namedInputs: readonly NamedInput[] = [
  { name: 'purchase_price',       label: 'Purchase Price',       source: { section: 'valuation',      path: 'purchase_price' },         format: 'currency' },
  { name: 'underwritten_value', label: 'Underwritten Value', source: { section: 'valuation', path: 'underwritten_value' }, format: 'currency' },
  { name: 'ltv_basis', label: 'Declared LTV Basis', source: { section: 'debt_structure', path: 'ltv_basis' }, format: 'text' },
  { name: 'ltv_total_project_cost', label: 'LTV Total Project Cost', source: { section: 'sources_uses', path: 'total_project_cost' }, format: 'currency' },
  { name: 'loan_amount',          label: 'Loan Amount',          source: { section: 'debt_structure', path: 'loan_amount' },            format: 'currency' },
  { name: 'annual_debt_service',  label: 'Annual Debt Service',  source: { section: 'debt_structure', path: 'annual_debt_service' },    format: 'currency' },
  ...coverageInputs,
  ...sizeNamedInputs('retail', { gross_leasable_area: 'Gross Leasable Area' }),
  { name: 'equity_total', label: 'Total Invested Equity', source: { section: 'sources_uses', path: 'equity_metrics.equity_total' }, format: 'currency' },
  { name: 'levered_cash_flow_y1', label: 'Year 1 Levered Cash Flow', source: { section: 'dcf', path: 'annual_cash_flows.Y1.net_cash_flow_levered' }, format: 'currency' },
  { name: 'total_uses',           label: 'Total Project Cost',   source: { section: 'sources_uses',   path: 'uses.total' },             format: 'currency' },
  { name: 'occupied_gla',         label: 'Occupied GLA',         source: { section: 'rent_roll',      path: 'occupied_gla' },           format: 'count' },
  { name: 'total_gla',            label: 'Total GLA',            source: { section: 'rent_roll',      path: 'total_gla' },              format: 'count' },
];

export const RETAIL_LAYOUT: WorkbookLayout = {
  assetClass: 'retail',
  pack: RETAIL_PACK,
  incomeLines,
  expenseLines,
  namedInputs,
};
