// RFC 0080: class metrics and RFC 0079 standard income metrics. RFC 0103:
// power never assumes full draw (metered kWh, else an explicit draw factor,
// measured PUE before design; zero landlord cost under metered pass-through),
// and mark_to_market replaces rent_index.
import type { ModuleManifest } from '../protocol.js';

export const DATA_CENTER_PACK: ModuleManifest = {
  "manifest_version": "1",
  "description": "RFC 0080 full builtin starter calculations, including RFC 0079 standard income metrics.",
  "id": "org.uwmd.pack.data_center",
  "name": "Data Center Starter Pack",
  "version": "1.0.0",
  "authors": [
    "UW Markdown Working Group"
  ],
  "license": "MIT",
  "requires_protocol": "^4.0.0",
  "requires_format": "^3.0",
  "requires_conformance": "verifier",
  "asset_classes": [
    "data_center"
  ],
  "calculations": [
    {
      "id": "price_per_sqft",
      "label": "Price / SqFt",
      "formula": "valuation.purchase_price / property.rentable_square_feet",
      "unit": "$",
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "cap_rate",
      "label": "Cap Rate",
      "formula": "noi_model.net_operating_income / valuation.purchase_price",
      "unit": "%",
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "ltv",
      "label": "LTV",
      "formula": "debt_structure.loan_amount / (debt_structure.ltv_basis == 'purchase-price' ? valuation.purchase_price : (debt_structure.ltv_basis == 'underwritten-value' ? valuation.underwritten_value : (debt_structure.ltv_basis == 'total-project-cost' ? sources_uses.total_project_cost : null)))",
      "unit": "%",
      "section_roles": {
        "debt_structure": "senior"
      },
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "ltc",
      "label": "LTC",
      "formula": "debt_structure.loan_amount / sources_uses.uses.total",
      "unit": "%",
      "section_roles": {
        "debt_structure": "senior"
      },
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "dscr_noi",
      "label": "DSCR (NOI)",
      "formula": "noi_model.net_operating_income / (conventions.dscr_debt_service == 'actual' ? debt_structure.annual_debt_service : (conventions.dscr_debt_service == 'amortizing-constant' ? debt_structure.amortizing_sizing_annual_debt_service : null))",
      "unit": "x",
      "section_roles": {
        "debt_structure": "senior"
      },
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "dscr_ncf",
      "label": "DSCR (NCF)",
      "formula": "noi_model.net_cash_flow / (conventions.dscr_debt_service == 'actual' ? debt_structure.annual_debt_service : (conventions.dscr_debt_service == 'amortizing-constant' ? debt_structure.amortizing_sizing_annual_debt_service : null))",
      "unit": "x",
      "section_roles": {
        "debt_structure": "senior"
      },
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "debt_yield_noi",
      "label": "Debt Yield (NOI)",
      "formula": "noi_model.net_operating_income / (conventions.debt_yield_balance == 'loan-at-close' ? debt_structure.loan_amount : (conventions.debt_yield_balance == 'balance-at-period' ? debt_structure.opening_balance : null))",
      "unit": "%",
      "section_roles": {
        "debt_structure": "senior"
      },
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "debt_yield_ncf",
      "label": "Debt Yield (NCF)",
      "formula": "noi_model.net_cash_flow / (conventions.debt_yield_balance == 'loan-at-close' ? debt_structure.loan_amount : (conventions.debt_yield_balance == 'balance-at-period' ? debt_structure.opening_balance : null))",
      "unit": "%",
      "section_roles": {
        "debt_structure": "senior"
      },
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "cash_on_cash",
      "label": "Cash-on-Cash",
      "formula": "sources_uses.equity_metrics.equity_total == null ? null : (dcf.annual_cash_flows.Y1.net_cash_flow_levered != null ? dcf.annual_cash_flows.Y1.net_cash_flow_levered : noi_model.net_operating_income - debt_structure.annual_debt_service) / sources_uses.equity_metrics.equity_total",
      "unit": "%",
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "utilization",
      "label": "Utilization",
      "formula": "dc_capacity.contracted_it_load_kw / dc_capacity.critical_it_load_kw",
      "unit": "%",
      "round_to": 4,
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "commissioned_share",
      "label": "Commissioned Share of Build-Out",
      "formula": "dc_capacity.critical_it_load_kw / dc_capacity.planned_it_load_kw",
      "unit": "%",
      "round_to": 4,
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "facility_load_kw",
      "label": "Facility Load at Design PUE",
      "formula": "dc_capacity.critical_it_load_kw * dc_capacity.design_pue",
      "unit": "kW",
      "round_to": 2,
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "annual_facility_kwh",
      "label": "Annual Facility kWh (Metered or Drawn)",
      "formula": "dc_power.metered_annual_kwh != null ? dc_power.metered_annual_kwh : (dc_power.draw_factor == null ? null : dc_capacity.contracted_it_load_kw * dc_power.draw_factor * (dc_capacity.measured_pue != null ? dc_capacity.measured_pue : dc_capacity.design_pue) * 8760)",
      "unit": "kWh",
      "round_to": 0,
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "annual_power_cost",
      "label": "Annual Power Cost (Landlord)",
      "formula": "dc_power.billing == 'metered_pass_through' ? 0 : (dc_power.stated_annual_power_cost != null ? dc_power.stated_annual_power_cost : ((dc_power.metered_annual_kwh != null ? dc_power.metered_annual_kwh : (dc_power.draw_factor == null ? null : dc_capacity.contracted_it_load_kw * dc_power.draw_factor * (dc_capacity.measured_pue != null ? dc_capacity.measured_pue : dc_capacity.design_pue) * 8760)) == null ? null : round((dc_power.metered_annual_kwh != null ? dc_power.metered_annual_kwh : (dc_power.draw_factor == null ? null : dc_capacity.contracted_it_load_kw * dc_power.draw_factor * (dc_capacity.measured_pue != null ? dc_capacity.measured_pue : dc_capacity.design_pue) * 8760)), 0) * dc_power.utility_rate_per_kwh))",
      "unit": "$",
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "power_cost_per_kw_month",
      "label": "Power Cost per kW-Month (Landlord)",
      "formula": "(dc_power.billing == 'metered_pass_through' ? 0 : (dc_power.stated_annual_power_cost != null ? dc_power.stated_annual_power_cost : ((dc_power.metered_annual_kwh != null ? dc_power.metered_annual_kwh : (dc_power.draw_factor == null ? null : dc_capacity.contracted_it_load_kw * dc_power.draw_factor * (dc_capacity.measured_pue != null ? dc_capacity.measured_pue : dc_capacity.design_pue) * 8760)) == null ? null : round((dc_power.metered_annual_kwh != null ? dc_power.metered_annual_kwh : (dc_power.draw_factor == null ? null : dc_capacity.contracted_it_load_kw * dc_power.draw_factor * (dc_capacity.measured_pue != null ? dc_capacity.measured_pue : dc_capacity.design_pue) * 8760)), 0) * dc_power.utility_rate_per_kwh))) == null ? null : round((dc_power.billing == 'metered_pass_through' ? 0 : (dc_power.stated_annual_power_cost != null ? dc_power.stated_annual_power_cost : ((dc_power.metered_annual_kwh != null ? dc_power.metered_annual_kwh : (dc_power.draw_factor == null ? null : dc_capacity.contracted_it_load_kw * dc_power.draw_factor * (dc_capacity.measured_pue != null ? dc_capacity.measured_pue : dc_capacity.design_pue) * 8760)) == null ? null : round((dc_power.metered_annual_kwh != null ? dc_power.metered_annual_kwh : (dc_power.draw_factor == null ? null : dc_capacity.contracted_it_load_kw * dc_power.draw_factor * (dc_capacity.measured_pue != null ? dc_capacity.measured_pue : dc_capacity.design_pue) * 8760)), 0) * dc_power.utility_rate_per_kwh))), 2) / (dc_capacity.contracted_it_load_kw * 12)",
      "unit": "$",
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "annual_rent_revenue",
      "label": "Annual Rent Revenue",
      "formula": "dc_revenue.rent_per_kw_month * dc_capacity.contracted_it_load_kw * 12",
      "unit": "$",
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "blended_revenue_per_kw_month",
      "label": "Blended Revenue per kW-Month",
      "formula": "(round((dc_revenue.rent_per_kw_month * dc_capacity.contracted_it_load_kw * 12), 2) + dc_revenue.interconnection_revenue_annual + dc_revenue.services_revenue_annual) / (dc_capacity.contracted_it_load_kw * 12)",
      "unit": "$",
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "mark_to_market",
      "label": "Mark-to-Market (Market vs In-Place Rent)",
      "formula": "(dc_revenue.market_rent_per_kw_month - dc_revenue.rent_per_kw_month) / dc_revenue.rent_per_kw_month",
      "unit": "%",
      "round_to": 4,
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "price_per_commissioned_kw",
      "label": "Price per Commissioned kW",
      "formula": "valuation.purchase_price / dc_capacity.critical_it_load_kw",
      "unit": "$",
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "noi_per_commissioned_kw",
      "label": "NOI per Commissioned kW",
      "formula": "noi_model.net_operating_income / dc_capacity.critical_it_load_kw",
      "unit": "$",
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "price_per_kw",
      "label": "Price / Critical IT kW",
      "formula": "valuation.purchase_price / property.critical_it_load_kw",
      "unit": "$",
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "noi_per_kw",
      "label": "NOI / Critical IT kW",
      "formula": "noi_model.net_operating_income / property.critical_it_load_kw",
      "unit": "$",
      "model": "decimal-core-1",
      "deterministic": true
    },
    {
      "id": "loan_per_kw",
      "label": "Loan / Critical IT kW",
      "formula": "debt_structure.loan_amount / property.critical_it_load_kw",
      "unit": "$",
      "model": "decimal-core-1",
      "deterministic": true,
      "section_roles": {
        "debt_structure": "senior"
      }
    }
  ]
};
