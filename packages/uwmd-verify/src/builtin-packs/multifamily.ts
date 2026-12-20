// Canonical multifamily calc pack.
//
// Single source of truth for the multifamily derived metrics. Consumed
// by the web editor (via @uwmd/core/browser), the @uwmd/excel converter (via
// emitExcelFormula), conformance tests, and any future asset-class viewer.
// Add a metric here once and every tool picks it up.
//
// Each formula is a Tier-3 safe expression evaluable by `evaluateCalc()`
// against a parsed .uw.md file. Field paths reference the canonical
// multifamily schema (see UW_FORMAT_SPEC §4 and the Parkview example).

import type { ModuleManifest } from '../protocol.js';

export const MULTIFAMILY_PACK: ModuleManifest = {
  manifest_version: '1',
  id: 'org.uwmd.pack.multifamily',
  name: 'Multifamily Starter Pack',
  version: '1.0.2',
  description:
    'Derived metrics for multifamily underwriting: cap rate, LTV, DSCR and debt yield on NOI and NCF, $/unit, $/sqft, price/unit, cash-on-cash.',
  authors: ['UW Markdown Working Group'],
  license: 'MIT',
  requires_protocol: '^4.0.0',
  requires_format: '^3.0',
  requires_conformance: 'verifier',
  asset_classes: ['multifamily'],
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
      id: 'loan_per_sqft',
      label: 'Loan / SqFt',
      formula: 'debt_structure.loan_amount / property.total_nra_sqft',
      unit: '$',
      model: 'decimal-core-1',
      deterministic: true,
      section_roles: { debt_structure: 'senior' },
    },
    {
      id: 'cash_on_cash',
      label: 'Cash-on-Cash',
      // Format §4.19: deal-level levered cash flow / total invested equity.
      // Y1 selects the stated year, independent of array ordering. No sponsor fallback.
      formula:
        'sources_uses.equity_metrics.equity_total == null ? null : (dcf.annual_cash_flows.Y1.net_cash_flow_levered != null ? dcf.annual_cash_flows.Y1.net_cash_flow_levered : noi_model.net_operating_income - debt_structure.annual_debt_service) / sources_uses.equity_metrics.equity_total',
      unit: '%',
      model: 'decimal-core-1',
      deterministic: true,
    },
  ],
};
