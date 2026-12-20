// Canonical senior-housing calc pack.
//
// Single source of truth for senior-housing derived metrics. Like hospitality,
// senior housing is an operating business rather than a lease: a large share of
// revenue is care fees rather than rent, and labor is the dominant expense. The
// class-distinctive metrics are therefore RevPOR (revenue per occupied unit per
// month), the labor ratio, and the care-revenue share — the three numbers that
// tell an underwriter whether the operator, not the real estate, is carrying the
// deal. Sizing is per unit, as in multifamily.

import type { ModuleManifest } from '../protocol.js';

export const SENIOR_HOUSING_PACK: ModuleManifest = {
  manifest_version: '1',
  id: 'org.uwmd.pack.senior_housing',
  name: 'Senior Housing Starter Pack',
  version: '1.0.1',
  description:
    'Derived metrics for senior-housing underwriting: cap rate, LTV, LTC, DSCR and debt yield on NOI and NCF, $/unit, loan/unit, NOI/unit, expense ratio, cash-on-cash, occupancy, RevPOR, labor ratio, and care-revenue ratio.',
  authors: ['UW Markdown Working Group'],
  license: 'MIT',
  requires_protocol: '^4.0.0',
  requires_format: '^3.0',
  requires_conformance: 'verifier',
  asset_classes: ['senior_housing'],
  calculations: [
    {
      id: 'cap_rate',
      label: 'Cap Rate',
      formula: 'noi_model.net_operating_income / valuation.purchase_price',
      unit: '%',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      id: 'ltv',
      label: 'LTV',
      formula: "debt_structure.loan_amount / (debt_structure.ltv_basis == 'purchase-price' ? valuation.purchase_price : (debt_structure.ltv_basis == 'underwritten-value' ? valuation.underwritten_value : (debt_structure.ltv_basis == 'total-project-cost' ? sources_uses.total_project_cost : null)))",
      unit: '%',
      model: 'decimal-core-1',
      deterministic: true,
      section_roles: { debt_structure: 'senior' },
    },
    {
      id: 'ltc',
      label: 'LTC',
      formula: 'debt_structure.loan_amount / sources_uses.uses.total',
      unit: '%',
      model: 'decimal-core-1',
      deterministic: true,
      section_roles: { debt_structure: 'senior' },
    },
    {
      id: 'dscr_noi',
      label: 'DSCR (NOI)',
      formula: "noi_model.net_operating_income / (conventions.dscr_debt_service == 'actual' ? debt_structure.annual_debt_service : (conventions.dscr_debt_service == 'amortizing-constant' ? debt_structure.amortizing_sizing_annual_debt_service : null))",
      unit: 'x',
      model: 'decimal-core-1',
      deterministic: true,
      section_roles: { debt_structure: 'senior' },
    },
    {
      id: 'dscr_ncf',
      label: 'DSCR (NCF)',
      formula: "noi_model.net_cash_flow / (conventions.dscr_debt_service == 'actual' ? debt_structure.annual_debt_service : (conventions.dscr_debt_service == 'amortizing-constant' ? debt_structure.amortizing_sizing_annual_debt_service : null))",
      unit: 'x',
      model: 'decimal-core-1',
      deterministic: true,
      section_roles: { debt_structure: 'senior' },
    },
    {
      id: 'debt_yield_noi',
      label: 'Debt Yield (NOI)',
      formula: "noi_model.net_operating_income / (conventions.debt_yield_balance == 'loan-at-close' ? debt_structure.loan_amount : (conventions.debt_yield_balance == 'balance-at-period' ? debt_structure.opening_balance : null))",
      unit: '%',
      model: 'decimal-core-1',
      deterministic: true,
      section_roles: { debt_structure: 'senior' },
    },
    {
      id: 'debt_yield_ncf',
      label: 'Debt Yield (NCF)',
      formula: "noi_model.net_cash_flow / (conventions.debt_yield_balance == 'loan-at-close' ? debt_structure.loan_amount : (conventions.debt_yield_balance == 'balance-at-period' ? debt_structure.opening_balance : null))",
      unit: '%',
      model: 'decimal-core-1',
      deterministic: true,
      section_roles: { debt_structure: 'senior' },
    },
    {
      id: 'price_per_unit',
      label: 'Price / Unit',
      formula: 'valuation.purchase_price / property.total_units',
      unit: '$',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      id: 'loan_per_unit',
      label: 'Loan / Unit',
      formula: 'debt_structure.loan_amount / property.total_units',
      unit: '$',
      model: 'decimal-core-1',
      deterministic: true,
      section_roles: { debt_structure: 'senior' },
    },
    {
      id: 'noi_per_unit',
      label: 'NOI / Unit',
      formula: 'noi_model.net_operating_income / property.total_units',
      unit: '$',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      id: 'expense_ratio',
      label: 'Operating Expense Ratio',
      formula:
        'noi_model.expenses.total_operating_expenses / noi_model.income.effective_gross_income',
      unit: '%',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      id: 'cash_on_cash',
      label: 'Cash-on-Cash',
      formula:
        'sources_uses.equity_metrics.equity_total == null ? null : (dcf.annual_cash_flows.Y1.net_cash_flow_levered != null ? dcf.annual_cash_flows.Y1.net_cash_flow_levered : noi_model.net_operating_income - debt_structure.annual_debt_service) / sources_uses.equity_metrics.equity_total',
      unit: '%',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      id: 'occupancy',
      label: 'Occupancy',
      formula: 'rent_roll.occupied_units / property.total_units',
      unit: '%',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      id: 'revpor',
      label: 'RevPOR (Monthly)',
      formula: 'noi_model.income.effective_gross_income / (rent_roll.occupied_units * 12)',
      unit: '$',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      id: 'labor_ratio',
      label: 'Labor Ratio',
      formula:
        'noi_model.total_labor_expense / noi_model.income.effective_gross_income',
      unit: '%',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      id: 'care_revenue_ratio',
      label: 'Care Revenue Ratio',
      formula: 'noi_model.income.care_revenue / noi_model.income.effective_gross_income',
      unit: '%',
      model: 'decimal-core-1',
      deterministic: true,
    },
  ],
};
