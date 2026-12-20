// Canonical self-storage calc pack.
//
// Single source of truth for self-storage derived metrics. The class-specific
// fields are net rentable square feet, rentable units, and both physical and
// economic occupancy.

import type { ModuleManifest } from '../protocol.js';

export const SELF_STORAGE_PACK: ModuleManifest = {
  manifest_version: '1',
  id: 'org.uwmd.pack.self_storage',
  name: 'Self-Storage Starter Pack',
  version: '1.0.1',
  description:
    'Derived metrics for self-storage underwriting: cap rate, LTV, LTC, DSCR and debt yield on NOI and NCF, $/NRSF, loan/NRSF, NOI/NRSF, expense ratio, cash-on-cash, physical occupancy, and economic occupancy.',
  authors: ['UW Markdown Working Group'],
  license: 'MIT',
  requires_protocol: '^4.0.0',
  requires_format: '^3.0',
  requires_conformance: 'verifier',
  asset_classes: ['self_storage'],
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
      id: 'price_per_nrsf',
      label: 'Price / NRSF',
      formula: 'valuation.purchase_price / property.net_rentable_square_feet',
      unit: '$',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      id: 'loan_per_nrsf',
      label: 'Loan / NRSF',
      formula: 'debt_structure.loan_amount / property.net_rentable_square_feet',
      unit: '$',
      model: 'decimal-core-1',
      deterministic: true,
      section_roles: { debt_structure: 'senior' },
    },
    {
      id: 'noi_per_nrsf',
      label: 'NOI / NRSF',
      formula: 'noi_model.net_operating_income / property.net_rentable_square_feet',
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
      id: 'physical_occupancy',
      label: 'Physical Occupancy',
      formula: 'rent_roll.occupied_units / property.rentable_units',
      unit: '%',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      id: 'economic_occupancy',
      label: 'Economic Occupancy',
      // RFC 0132: both amounts assert one common period and property scope.
      formula: 'rent_roll.economic_occupancy_inputs.gross_potential_rent > 0 ? rent_roll.economic_occupancy_inputs.rent_collected / rent_roll.economic_occupancy_inputs.gross_potential_rent : null',
      unit: '%',
      model: 'decimal-core-1',
      deterministic: true,
    },
  ],
};
