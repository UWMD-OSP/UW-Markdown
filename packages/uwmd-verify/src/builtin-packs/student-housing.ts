// Canonical student-housing calc pack.
//
// Single source of truth for student-housing derived metrics. The class looks
// like multifamily but is not underwritten like it: leases are signed per BED,
// not per unit, so every sizing and occupancy metric is keyed off
// `property.total_beds`. The defining metric is the pre-lease rate — the share
// of beds already committed for the coming academic year. Student housing
// re-leases essentially its entire rent roll on one date, so pre-lease velocity
// is the leading indicator of next year's revenue in a way no trailing
// occupancy figure can be.

import type { ModuleManifest } from '../protocol.js';

export const STUDENT_HOUSING_PACK: ModuleManifest = {
  manifest_version: '1',
  id: 'org.uwmd.pack.student_housing',
  name: 'Student Housing Starter Pack',
  version: '1.0.1',
  description:
    'Derived metrics for student-housing underwriting: cap rate, LTV, LTC, DSCR and debt yield on NOI and NCF, $/bed, loan/bed, NOI/bed, expense ratio, cash-on-cash, occupancy, pre-lease rate, revenue per bed, and monthly rent per bed.',
  authors: ['UW Markdown Working Group'],
  license: 'MIT',
  requires_protocol: '^4.0.0',
  requires_format: '^3.0',
  requires_conformance: 'verifier',
  asset_classes: ['student_housing'],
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
      id: 'price_per_bed',
      label: 'Price / Bed',
      formula: 'valuation.purchase_price / property.total_beds',
      unit: '$',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      id: 'loan_per_bed',
      label: 'Loan / Bed',
      formula: 'debt_structure.loan_amount / property.total_beds',
      unit: '$',
      model: 'decimal-core-1',
      deterministic: true,
      section_roles: { debt_structure: 'senior' },
    },
    {
      id: 'noi_per_bed',
      label: 'NOI / Bed',
      formula: 'noi_model.net_operating_income / property.total_beds',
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
      label: 'Occupancy (by Bed)',
      formula: 'rent_roll.occupied_beds / property.total_beds',
      unit: '%',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      id: 'pre_lease_rate',
      label: 'Pre-Lease Rate',
      formula: 'rent_roll.preleased_beds / property.total_beds',
      unit: '%',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      id: 'revenue_per_bed',
      label: 'Revenue / Bed',
      formula: 'noi_model.income.effective_gross_income / property.total_beds',
      unit: '$',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      id: 'rent_per_bed_monthly',
      label: 'Rent / Bed (Monthly)',
      // Format §4.5 states gross_potential_rent as `{ value, source, ... }`,
      // so the formula reads the object's value, never the object.
      formula: 'noi_model.income.gross_potential_rent.value / (property.total_beds * 12)',
      unit: '$',
      model: 'decimal-core-1',
      deterministic: true,
    },
  ],
};
