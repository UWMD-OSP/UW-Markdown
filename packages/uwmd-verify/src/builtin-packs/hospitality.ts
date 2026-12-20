// Canonical hospitality calc pack.
//
// Single source of truth for hospitality derived metrics. Hotels size by keys
// rather than square feet, and their distinctive operating statistics — ADR,
// RevPAR, occupancy, and GOP margin — are ratios over room nights rather than
// over area. Available and occupied room nights live in `rent_roll` (the same
// place self-storage keeps occupied units); `noi_model` carries the USALI-shaped
// departmental income and the gross operating profit subtotal.

import type { ModuleManifest } from '../protocol.js';

export const HOSPITALITY_PACK: ModuleManifest = {
  manifest_version: '1',
  id: 'org.uwmd.pack.hospitality',
  name: 'Hospitality Starter Pack',
  version: '1.0.2',
  description:
    'Derived metrics for hospitality underwriting: cap rate, LTV, LTC, DSCR and debt yield on NOI and NCF, $/key, loan/key, NOI/key, expense ratio, cash-on-cash, occupancy, ADR, RevPAR, and GOP margin.',
  authors: ['UW Markdown Working Group'],
  license: 'MIT',
  requires_protocol: '^4.0.0',
  requires_format: '^3.0',
  requires_conformance: 'verifier',
  asset_classes: ['hospitality'],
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
      id: 'price_per_key',
      label: 'Price / Key',
      formula: 'valuation.purchase_price / property.keys',
      unit: '$',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      id: 'loan_per_key',
      label: 'Loan / Key',
      formula: 'debt_structure.loan_amount / property.keys',
      unit: '$',
      model: 'decimal-core-1',
      deterministic: true,
      section_roles: { debt_structure: 'senior' },
    },
    {
      id: 'noi_per_key',
      label: 'NOI / Key',
      formula: 'noi_model.net_operating_income / property.keys',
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
      formula: 'rent_roll.occupied_room_nights / rent_roll.available_room_nights',
      unit: '%',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      id: 'adr',
      label: 'ADR',
      formula: 'noi_model.income.rooms_revenue / rent_roll.occupied_room_nights',
      unit: '$',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      id: 'revpar',
      label: 'RevPAR',
      formula: 'noi_model.income.rooms_revenue / rent_roll.available_room_nights',
      unit: '$',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      id: 'gop_margin',
      label: 'GOP Margin',
      formula:
        'noi_model.gross_operating_profit / noi_model.income.effective_gross_income',
      unit: '%',
      model: 'decimal-core-1',
      deterministic: true,
    },
    {
      "id": "total_room_revenue",
      "label": "Total Room Revenue",
      "formula": "noi_model.income.rooms_revenue",
      "unit": "$",
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "room_revenue_per_key",
      "label": "Room Revenue / Key",
      "formula": "noi_model.income.rooms_revenue / property.keys",
      "unit": "$",
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "revpar_index",
      "label": "RevPAR Index vs Market",
      "formula": "noi_model.income.rooms_revenue == null || rent_roll.available_room_nights == null || hotel_metrics.market_revpar == null ? null : (round((noi_model.income.rooms_revenue / rent_roll.available_room_nights), 2) / hotel_metrics.market_revpar)",
      "unit": "x",
      "round_to": 4,
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "fb_gross_margin",
      "label": "F&B Gross Margin",
      "formula": "hotel_food_beverage.fb_revenue == null || hotel_food_beverage.fb_cogs == null ? null : ((hotel_food_beverage.fb_revenue - hotel_food_beverage.fb_cogs) / hotel_food_beverage.fb_revenue)",
      "unit": "%",
      "round_to": 4,
      "model": "decimal-core-1",
      "deterministic": true
    },
  ],
};
