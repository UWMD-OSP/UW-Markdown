---
uw_version: "3.0"
currency_code: "USD"
deal_id: "uw_2026_a3f9b1"
deal_name: "Parkview Apartments — Glendale, AZ"
created: "2026-04-24T09:00:00Z"
last_modified: "2026-04-25T17:56:42.213Z"

property_address: "1234 W Palisade Wash Rd"
city: "Glendale"
state: "AZ"
zip: "85301"
asset_class: "multifamily"
asset_subtype: "garden_style"
loan_type: "permanent"
scenario: "stabilized_acquisition"

status: "in_progress"
deal_stage: "full_underwrite"
recommendation: "pending"

conventions:
  reserves_placement: above-noi
  dscr_basis: noi
  dscr_debt_service: amortizing-constant
  debt_yield_income: noi
  debt_yield_balance: loan-at-close
  exit_noi_basis: forward-12
quick_metrics:
  purchase_price:    7200000
  loan_amount:       5040000
  noi_underwritten:  396635
  dscr_noi: 1.109
  dscr_noi_dscr_debt_service: amortizing-constant
  ltv:               0.70
  debt_yield_noi: 0.0787
  debt_yield_noi_balance: loan-at-close
  cap_rate:          0.0551
  irr_projected:     0.0657
  equity_required:   2400000

flags:
  - "dscr_warning_amortizing"
  - "loss_to_lease_present"
blocking_flags: []

tier: "analyst"
institution_config_id: null
created_by: "wizard"
source_documents:
  - "parkview_rent_roll_apr2026.xlsx"
  - "parkview_t12_2025.pdf"
---

> Synthetic example: every name, party and figure in this record is fictional.

# Parkview Apartments — Glendale, AZ

> **Deal ID:** uw_2026_a3f9b1 | **Scenario:** Stabilized Acquisition | **Status:** In Progress — Full Underwrite  
> **48 Units** | **1987 Vintage** | **$7,200,000 Purchase** | **$150,000/Unit** | **5.51% Cap Rate**

---

## Deal Context {#deal_context}

Parkview is a 48-unit garden-style multifamily in the Camelback corridor of Glendale, AZ — a stable, infill westside Phoenix submarket with consistent renter demand driven by proximity to Sidewinder Stadium, Ridgeline Health campuses, and the Lariat Commons entertainment district. The property has been owner-operated for 14 years with below-market rents and deferred professional management, which is exactly the inefficiency that creates the buy opportunity here.

The thesis is straightforward: acquire at a realistic in-place yield, replace management, push rents toward market over the first 18 months through natural turnover, and hold for 5 years as the submarket continues to absorb population growth from Phoenix metro expansion. No heavy value-add capital required — this is an income play with a moderate rent-growth kicker, not a repositioning.

The owner is motivated — estate sale situation, wants a clean close. LOI accepted at $7.2M. 45-day due diligence, 30-day close. We are competing against one other buyer who is likely financing through a local bank.

```json uw:section=deal_context source=manual ts=2026-04-24T09:15:00Z v=1 confidence=high
{
  "_meta": {
    "section": "deal_context",
    "provenance": {
      "source": "manual",
      "actor": "analyst",
      "agent_id": "user",
      "agent_version": null,
      "timestamp": "2026-04-24T09:15:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    }
  },
  "_notes": "DSCR tightens once IO burns off — model at amortizing rate before committing. Check if lender will go 24mo IO.",
  "deal_summary": "48-unit garden-style multifamily in Glendale AZ (westside Phoenix). Stabilized acquisition, owner-operated with below-market rents. Buy at in-place yield, professionalize management, push rents through natural turnover. 5-year hold.",
  "investment_thesis": "Owner-operated asset with 4.21% loss-to-lease. Management replacement + lease-up to market rents over 18 months without capital outlay. Infill submarket with positive population growth and limited new supply at this price point.",
  "acquisition_rationale": "Estate sale — motivated seller, clean title, no major deferred maintenance flagged in preliminary walk. LOI accepted at $7.2M after 3 weeks of marketing.",
  "value_creation_strategy": "Replace property management (current PM charges 10% — benchmark is 5.5%). Execute lease renewals at market rents through natural turnover. No renovation capex required on units themselves — common areas recently updated by seller.",
  "hold_strategy": "long_term_hold",
  "exit_strategy_description": "Refinance at year 5 into agency debt if NOI supports; alternatively sell into a market with cap rate compression if Phoenix growth narrative holds. Exit cap assumption of 6.0% is 50bps wide of current market — conservative.",
  "deal_goal": "Cash-flowing stabilized asset at sub-market entry with rent-growth optionality. Target 6%+ levered IRR with downside protected by infill location and functional demand.",
  "special_circumstances": "Estate sale. Current owner is out-of-state heir, not a sophisticated real estate operator. Management is month-to-month with a local PM firm. Seller wants clean close — no seller financing, no contingencies beyond standard DD.",
  "known_risks_user_identified": [
    "DSCR compresses to ~1.11x once IO period ends — tight if NOI doesn't grow as projected",
    "Loss-to-lease means current income understates potential but also means leases are stale and renewal risk exists",
    "Phoenix metro supply pipeline is elevated for 2026-2027 — may pressure rent growth in year 2",
    "Seller's T-12 prepared by management company, not CPA — expenses may be understated"
  ],
  "known_opportunities_user_identified": [
    "Management fee reduction from 10% to 5.5% adds ~$29k NOI immediately",
    "Natural turnover at 25-30%/yr means rents can reach market within 18-24 months without buyouts",
    "Submarket has <5% vacancy — strong renter demand provides cushion on lease-up timing"
  ],
  "deal_history": "Off-market introduction through estate attorney. No formal listing. Two offers submitted — ours and one local buyer. Seller chose us on certainty of close.",
  "time_constraints": {
    "loi_deadline": "2026-04-10",
    "due_diligence_period_days": 45,
    "close_deadline": "2026-06-24",
    "hard_deadline": true,
    "notes": "Seller has estate court approval deadline in late June — hard close required by June 24."
  },
  "competitive_situation": "One competing offer from a local Phoenix buyer believed to be using a community bank bridge loan. Our conventional 70% LTV permanent financing at a known lender gives us execution certainty advantage.",
  "lender_preferences": {
    "preferred_lender_type": "bank",
    "preferred_loan_type": "conventional",
    "rate_ceiling_pct": 0.065,
    "min_io_period_months": 12,
    "max_recourse": "partial",
    "notes": "Prefer 24mo IO if available. At 12mo IO, DSCR at amortizing is 1.11x — acceptable but tight. 24mo IO gives time for rent growth to build before full debt service kicks in."
  },
  "investor_context": {
    "portfolio_role": "core_plus",
    "target_market_fit": "Secondary Phoenix metro, B-class multifamily — fits buy box",
    "buy_box_fit": "strong",
    "buy_box_exception_reason": null,
    "tax_considerations": "Cost segregation study planned at acquisition. Bonus depreciation on personal property components.",
    "depreciation_strategy": "Cost seg year 1 to accelerate depreciation on short-life components"
  },
  "deal_tags": [
    "multifamily",
    "phoenix_metro",
    "stabilized",
    "estate_sale",
    "below_market_rents",
    "management_upside"
  ],
  "ai_synthesis": {
    "generated": false,
    "summary": null,
    "key_risks_identified": [],
    "key_strengths_identified": [],
    "overall_impression": null,
    "generated_by": null,
    "generated_at": null
  }
}
```

---

## Property {#property}

Parkview Apartments is a two-story, wood-frame garden-style apartment complex comprising 48 units across four buildings on a 1.8-acre parcel. Built in 1987, the property received a common area renovation in 2023 (new leasing office, resurfaced parking, landscaping refresh). Unit interiors are original but functional — no deferred maintenance flagged in the walk-through; appliances aging but operational.

The Camelback/Glendale submarket sits between Loop 101 and the I-17 corridor, with strong renter demand from healthcare workers (Ridgeline Westside Medical Center 1.2 miles), sports/entertainment employees (Sidewinder Stadium 3 miles), and workforce renters priced out of Scottsdale and Tempe.

```json uw:section=property source=manual ts=2026-04-24T09:05:00Z v=1 confidence=high
{
  "_meta": {
    "section": "property",
    "provenance": {
      "source": "manual",
      "resolution": "user_input",
      "actor": "analyst",
      "agent_id": "wizard",
      "agent_version": "4.0.0",
      "timestamp": "2026-04-24T09:05:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    }
  },
  "_notes": null,
  "address": {
    "street": "1234 W Palisade Wash Rd",
    "city": "Glendale",
    "state": "AZ",
    "zip": "85301",
    "county": "Maricopa",
    "apn": "148-23-456",
    "legal_description": "Parkview Estates Lot 7, Maricopa County, AZ",
    "coordinates": {
      "lat": 33.5095,
      "lng": -112.1845
    }
  },
  "asset_class": "multifamily",
  "asset_subtype": "garden_style",
  "year_built": 1987,
  "year_renovated": 2023,
  "total_units": 48,
  "total_nra_sqft": 41400,
  "land_area_sqft": 78408,
  "land_area_acres": 1.8,
  "stories": 2,
  "building_class": "B",
  "construction_type": "wood_frame",
  "parking_spaces": 72,
  "parking_ratio": 1.5,
  "parking_type": "surface",
  "amenities": [
    "laundry_room",
    "pool",
    "covered_parking_partial",
    "leasing_office"
  ],
  "condition": "average_good",
  "deferred_maintenance_est": 0,
  "recent_capex_description": "Common area renovation 2023: new leasing office, parking resurfacing, landscaping.",
  "recent_capex_amount": 185000,
  "zoning": "R-3 Multi-Family Residential",
  "flood_zone": "X — Minimal flood hazard",
  "opportunity_zone": false,
  "hud_qualified_census_tract": false,
  "environmental_concerns_noted": false
}
```

---

## Ownership & Acquisition {#ownership}

Current owner is the Hartwell Family Trust, administered by an out-of-state executor following the death of the original owner in late 2025. Property has been under the same ownership since 2011. No existing debt — property is free and clear, which simplifies the transaction.

```json uw:section=ownership source=manual ts=2026-04-24T09:08:00Z v=1 confidence=high
{
  "_meta": {
    "section": "ownership",
    "provenance": {
      "source": "manual",
      "resolution": "user_input",
      "actor": "analyst",
      "agent_id": "wizard",
      "agent_version": "4.0.0",
      "timestamp": "2026-04-24T09:08:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    }
  },
  "_notes": null,
  "transaction_type": "acquisition",
  "current_owner": "Hartwell Family Trust",
  "acquisition_date": null,
  "acquisition_price": null,
  "current_estimated_value": 7200000,
  "existing_debt": {
    "outstanding_balance": 0,
    "rate": null,
    "maturity": null,
    "lender": null,
    "prepayment_penalty_est": 0
  },
  "borrowing_entity": {
    "name": "Camelback Realty Partners LLC",
    "type": "llc",
    "state_of_formation": "AZ",
    "year_formed": 2019,
    "ein": "85-XXXXXXX"
  },
  "ownership_structure_notes": "Single-member LLC, managing member is the principal borrower.",
  "key_man_identified": true,
  "foreign_ownership_pct": 0,
  "anonymous_ownership_flags": false
}
```

---

## Rent Roll {#rent_roll}

As of April 1, 2026. 45 of 48 units occupied (93.75% physical occupancy). Three vacancies: two 1BR units undergoing make-ready, one 2BR on notice. In-place rents are below market across both unit types — average 4.5% loss-to-lease on 1BR, 3.9% on 2BR. Seven units are month-to-month. No concessions currently offered.

| Type | Count | Avg SF | Avg In-Place | Avg Market | Loss-to-Lease | Occupancy |
|---|---|---|---|---|---|---|
| 1BR/1BA | 24 | 750 | $1,050 | $1,100 | $50 | 91.7% (22/24) |
| 2BR/2BA | 24 | 975 | $1,225 | $1,275 | $50 | 95.8% (23/24) |
| **Total** | **48** | **863** | **$1,138** | **$1,188** | **$50** | **93.8%** |

```json uw:section=rent_roll source=agent/rent-roll-extractor ts=2026-04-24T10:12:00Z v=1 confidence=high
{
  "_meta": {
    "section": "rent_roll",
    "provenance": {
      "source": "agent/rent-roll-extractor",
      "actor": "system",
      "agent_id": "rent-roll-extractor",
      "agent_version": "1.0.0",
      "timestamp": "2026-04-24T10:12:00Z",
      "notes": "Parsed from parkview_rent_roll_apr2026.xlsx. 48 unit records found, 0 parse errors."
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [
        "7_units_month_to_month"
      ],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    },
    "integrity": {
      "input_hash": "sha256:e3b0c44298fc",
      "parent_hash": null
    }
  },
  "_notes": null,
  "rent_roll_type": "multifamily",
  "as_of_date": "2026-04-01",
  "total_units": 48,
  "occupied_units": 45,
  "vacant_units": 2,
  "notice_units": 1,
  "model_units": 0,
  "down_units": 0,
  "physical_occupancy_pct": 0.9375,
  "economic_occupancy_pct": 0.9167,
  "gross_potential_rent_monthly": 54600,
  "gross_potential_rent_annual": 655200,
  "in_place_rent_monthly": 51275,
  "in_place_rent_annual": 615300,
  "loss_to_lease_monthly": 2400,
  "loss_to_lease_pct": 0.0421,
  "concessions_monthly": 0,
  "concessions_annual": 0,
  "net_effective_rent_monthly": 51275,
  "month_to_month_units": 7,
  "month_to_month_pct": 0.1458,
  "units": "[ 48 unit records — see source file parkview_rent_roll_apr2026.xlsx ]",
  "unit_mix_summary": [
    {
      "unit_type": "1BR/1BA",
      "count": 24,
      "avg_sqft": 750,
      "avg_rent_inplace": 1050,
      "avg_rent_market": 1100,
      "loss_to_lease_avg": 50,
      "occupancy_pct": 0.9167,
      "pct_of_total": 0.5
    },
    {
      "unit_type": "2BR/2BA",
      "count": 24,
      "avg_sqft": 975,
      "avg_rent_inplace": 1225,
      "avg_rent_market": 1275,
      "loss_to_lease_avg": 50,
      "occupancy_pct": 0.9583,
      "pct_of_total": 0.5
    }
  ],
  "lease_expiration_schedule": [
    {
      "month": "2026-05",
      "expiring_count": 4,
      "expiring_rent_monthly": 4500,
      "pct_of_total_income": 0.088
    },
    {
      "month": "2026-06",
      "expiring_count": 6,
      "expiring_rent_monthly": 6900,
      "pct_of_total_income": 0.135
    },
    {
      "month": "2026-07",
      "expiring_count": 5,
      "expiring_rent_monthly": 5875,
      "pct_of_total_income": 0.115
    },
    {
      "month": "2026-08",
      "expiring_count": 8,
      "expiring_rent_monthly": 9400,
      "pct_of_total_income": 0.183
    },
    {
      "month": "2026-09",
      "expiring_count": 6,
      "expiring_rent_monthly": 7050,
      "pct_of_total_income": 0.138
    },
    {
      "month": "2026-10",
      "expiring_count": 4,
      "expiring_rent_monthly": 4800,
      "pct_of_total_income": 0.094
    },
    {
      "month": "2026-11",
      "expiring_count": 3,
      "expiring_rent_monthly": 3525,
      "pct_of_total_income": 0.069
    },
    {
      "month": "2026-12",
      "expiring_count": 2,
      "expiring_rent_monthly": 2400,
      "pct_of_total_income": 0.047
    }
  ]
}
```

---

## Operating Statement {#operating_statement}

T-12 through December 2025. Prepared by property management company, not CPA-certified. Expense audit recommended — management fee is stated at 10% (above market benchmark of 5-6%) and utilities appear understated vs. comparable properties. NOI of $412,000 is treated as a ceiling, not a floor, in underwriting.

| Line Item | T-12 Actual | UW | Variance | Note |
|---|---|---|---|---|
| Gross Potential Rent | $655,200 | $655,200 | — | At current asking rent |
| Vacancy / Credit Loss | ($32,760) | ($45,864) | ($13,104) | UW 7% vs. T-12 5% |
| Other Income | $18,000 | $21,600 | $3,600 | Add parking income |
| **EGI** | **$640,440** | **$630,936** | | |
| Real Estate Taxes | ($36,600) | ($58,000) | ($21,400) | Buyer's conservative allowance, about 0.8% of price. |
| Insurance | ($24,500) | ($28,800) | ($4,300) | Benchmarked to 0.4% |
| Management Fees | ($64,044) | ($34,701) | $29,343 | 10% → 5.5% on EGI |
| Payroll & Benefits | ($26,400) | ($28,800) | ($2,400) | Benchmarked |
| Utilities | ($21,600) | ($24,000) | ($2,400) | Slightly understated |
| Repairs & Maintenance | ($21,600) | ($24,000) | ($2,400) | Benchmarked |
| Contract Services | ($8,400) | ($9,600) | ($1,200) | Benchmarked |
| Administrative | ($6,000) | ($7,200) | ($1,200) | Benchmarked |
| Professional Fees | ($4,800) | ($4,800) | — | |
| Replacement Reserves | ($14,400) | ($14,400) | — | $300/unit |
| **Total OpEx** | **($228,344)** | **($234,301)** | | |
| **NOI** | **$412,096** | **$396,635** | | |

```json uw:section=operating_statement variant=t12 source=agent/statement-extractor ts=2026-04-24T10:18:00Z v=1 confidence=medium
{
  "_meta": {
    "section": "operating_statement",
    "provenance": {
      "source": "agent/statement-extractor",
      "actor": "system",
      "agent_id": "statement-extractor",
      "agent_version": "1.0.0",
      "timestamp": "2026-04-24T10:18:00Z",
      "notes": "Management company-prepared. Management fee at 10% of EGI is 450bps above market benchmark. Recommend requesting trailing 24-month statements and utility bills."
    },
    "quality": {
      "confidence": "medium",
      "human_review_required": true,
      "flags": [
        "management_fee_above_market",
        "utilities_potentially_understated",
        "not_cpa_certified"
      ],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    },
    "integrity": {
      "input_hash": "sha256:a1b2c3d4e5f6",
      "parent_hash": null
    }
  },
  "_notes": "CPA review or utility bill cross-check needed before credit committee.",
  "period_type": "T12",
  "period_start": "2025-01-01",
  "period_end": "2025-12-31",
  "annualized": true,
  "statement_prepared_by": "management_company",
  "cpa_certified": false,
  "income": {
    "gross_potential_rent": 655200,
    "less_vacancy_credit_loss": 32760,
    "vacancy_pct": 0.05,
    "less_concessions": 0,
    "less_loss_to_lease": 0,
    "other_income": {
      "laundry": 12000,
      "parking": 0,
      "pet_fees": 3600,
      "late_fees": 2400,
      "storage": 0,
      "utility_reimbursements": 0,
      "cable_internet": 0,
      "vending": 0,
      "lease_termination_fees": 0,
      "insurance_proceeds": 0,
      "other": 0,
      "total": 18000
    },
    "effective_gross_income": 640440
  },
  "expenses": {
    "real_estate_taxes": 36600,
    "insurance": 24500,
    "management_fees": 64044,
    "management_fee_pct_egi": 0.1,
    "payroll_benefits": 26400,
    "utilities": {
      "electric": 8400,
      "gas": 4800,
      "water_sewer": 7200,
      "trash": 1200,
      "total": 21600
    },
    "repairs_maintenance": 21600,
    "contract_services": 8400,
    "marketing_advertising": 0,
    "administrative": 6000,
    "professional_fees": 4800,
    "capital_expenditures_actual": 0,
    "replacement_reserves": 14400,
    "other_expenses": 0,
    "total_operating_expenses": 228344
  },
  "net_operating_income": 412096,
  "expense_ratio": 0.3565,
  "noi_margin": 0.6435,
  "noi_per_unit": 8585,
  "noi_per_sqft": 9.95,
  "anomalies": [
    "management_fee_10pct_of_egi_above_market_benchmark_5.5pct"
  ],
  "non_recurring_items": []
}
```

---

## Underwritten NOI {#noi_model}

Underwriting applies three key adjustments to the T-12: (1) vacancy normalized to 7% reflecting submarket average versus the owner's reported 5%; (2) management fee reduced from 10% to 5.5% EGI, reflecting market rate and the new management agreement in negotiation; (3) real estate taxes include the buyer's conservative allowance, about 0.8% of price. All other expenses benchmarked to asset class norms — utilities and payroll slightly above T-12 actuals to reflect conservative underwriting.

```json uw:section=noi_model source=system/calculations.ts ts=2026-04-24T11:05:00Z v=1 confidence=high
{
  "_meta": {
    "section": "noi_model",
    "provenance": {
      "source": "system/calculations.ts",
      "actor": "system",
      "agent_id": "engine",
      "agent_version": "3.2.1",
      "timestamp": "2026-04-24T11:05:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    },
    "integrity": {
      "input_hash": "sha256:f7e8d9c0b1a2",
      "parent_hash": null
    }
  },
  "_notes": null,
  "underwriting_basis": "stabilized",
  "coverage_period": {"start": "2026-07-01", "end_exclusive": "2027-07-01", "point_in_time": "closing"},
  "income": {
    "gross_potential_rent": {
      "value": 655200,
      "source": "rent_roll",
      "per_unit_monthly": 1138,
      "per_sqft_annually": 15.82,
      "rationale": "In-place rents at current market asking — not marked to full market to avoid loss-to-lease assumption risk"
    },
    "vacancy_credit_loss": {
      "value": 45864,
      "rate_applied": 0.07,
      "source": "underwritten",
      "vs_t12_actual": 0.05,
      "vs_submarket_avg": 0.048,
      "rationale": "Normalized to 7% — T-12 actual of 5% reflects owner's aggressive management; submarket avg 4.8% per Mesquite Market Data Q1 2026; underwrite to 7% to cushion for management transition turnover"
    },
    "concessions": {
      "value": 0,
      "rationale": "No concessions currently offered; none assumed"
    },
    "loss_to_lease": {
      "value": 0,
      "rationale": "Rent roll underwritten at in-place rents, not market rents — loss-to-lease is upside, not included in base case"
    },
    "other_income": {
      "value": 21600,
      "vs_t12": 3600,
      "non_recurring_excluded": 0,
      "breakdown": {
        "laundry": 12000,
        "pet_fees": 4800,
        "late_fees": 2400,
        "parking_add": 2400
      }
    },
    "effective_gross_income": 630936
  },
  "expenses": {
    "real_estate_taxes": {
      "value": 58000,
      "per_unit": 1208,
      "source": "buyer_allowance",
      "rationale": "Buyer's conservative allowance, about 0.8% of price.",
      "benchmark_low": 48000,
      "benchmark_high": 64000
    },
    "insurance": {
      "value": 28800,
      "pct_of_estimated_value": 0.004,
      "source": "benchmark"
    },
    "management_fees": {
      "value": 34701,
      "rate_pct": 0.055,
      "applied_to": "egi",
      "source": "contract"
    },
    "payroll_benefits": {
      "value": 28800,
      "per_unit": 600,
      "source": "benchmark"
    },
    "utilities": {
      "value": 24000,
      "per_unit": 500,
      "source": "benchmark"
    },
    "repairs_maintenance": {
      "value": 24000,
      "per_unit": 500,
      "source": "benchmark"
    },
    "contract_services": {
      "value": 9600,
      "per_unit": 200,
      "source": "benchmark"
    },
    "marketing_advertising": {
      "value": 0,
      "source": "benchmark"
    },
    "administrative": {
      "value": 7200,
      "per_unit": 150,
      "source": "benchmark"
    },
    "professional_fees": {
      "value": 4800,
      "source": "actual"
    },
    "replacement_reserves": {
      "value": 14400,
      "per_unit": 300,
      "source": "benchmark"
    },
    "total_operating_expenses": 234301,
    "expense_ratio": 0.3713,
    "expense_per_unit": 4881,
    "expense_per_sqft": 5.66,
    "vs_benchmark_assessment": "within_range"
  },
  "net_operating_income": 396635,
  "noi_per_unit": 8263,
  "noi_per_sqft": 9.58,
  "noi_margin": 0.6287,
  "vs_t12_noi": 412096,
  "vs_t12_variance_pct": -0.0375,
  "variance_explanation": "UW NOI is 3.8% below T-12 due to higher vacancy assumption (+200bps) and higher buyer's tax allowance, partially offset by management fee reduction.",
  "projections": {
    "year_1": {
      "revenue_growth_rate": 0.03,
      "expense_growth_rate": 0.025,
      "projected_egi": 649864,
      "projected_opex": 240159,
      "projected_noi": 409705
    },
    "year_2": {
      "projected_noi": 423197
    }
  }
}
```

---

## Valuation {#valuation}

Income approach produces a value of $7,198,000 at the underwritten NOI and a 5.51% market cap rate — essentially at purchase price, confirming the deal is priced at market. No appraisal in hand yet; ordered, expected within 20 days of contract execution.

```json uw:section=valuation source=system/calculations.ts ts=2026-04-24T11:06:00Z v=1 confidence=medium
{
  "_meta": {
    "section": "valuation",
    "provenance": {
      "source": "system/calculations.ts",
      "actor": "system",
      "agent_id": "engine",
      "agent_version": "3.2.1",
      "timestamp": "2026-04-24T11:06:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "medium",
      "human_review_required": true,
      "flags": [
        "appraisal_not_yet_received"
      ],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    },
    "integrity": {
      "input_hash": "sha256:f7e8d9c0b1a2",
      "parent_hash": null
    }
  },
  "_notes": "Appraisal ordered 2026-04-22, expected 2026-05-12. UW value essentially at purchase price — deal is priced at market, not below.",
  "purchase_price": 7200000,
  "purchase_price_per_unit": 150000,
  "purchase_price_per_sqft": 174,
  "gross_rent_multiplier": 10.99,
  "income_approach": {
    "cap_rate_applied": 0.0551,
    "cap_rate_source": "market_comparable",
    "cap_rate_range": {
      "low": 0.05,
      "mid": 0.0551,
      "high": 0.06
    },
    "noi_used": 396635,
    "noi_source": "underwritten",
    "indicated_value": 7198000,
    "value_per_unit": 149958,
    "value_per_sqft": 174
  },
  "appraised_value": null,
  "appraised_as_of": null,
  "appraiser_name": null,
  "appraisal_report_date": null,
  "appraisal_approach": null,
  "appraisal_cap_rate": null,
  "sales_comparison": {
    "indicated_value": null,
    "price_per_unit_range_low": 135000,
    "price_per_unit_range_high": 165000,
    "comp_count": null
  },
  "uw_value_vs_purchase_price_pct": -0.0003,
  "uw_value_vs_appraised_pct": null,
  "appraisal_inflation_flag": false,
  "value_used_for_ltv": 7200000,
  "value_used_for_ltv_basis": "purchase_price"
}
```

---

## Debt Structure {#debt_structure}

Conventional permanent loan of $5,040,000 at 70% LTV. Rate locked at 5.875% fixed for 5-year term with 30-year amortization and 12 months interest-only. Year-1 debt service is $296,100, interest only. From month 13 the amortizing payment is $29,813.50 a month, $357,762.04 a year. Coverage is 1.340x in the interest-only year and 1.109x on the amortizing payment.

**The loan is an exception to this example's limits.** This example's limits are 70% loan to value, 1.25x coverage on the amortizing payment and a 9% debt yield. They allow $5,040,000, $4,470,101 and $4,407,056. Debt yield governs, and the loan is $632,944 over it. Headroom is 0 basis points on loan to value, -0.141x on coverage and -113 basis points on debt yield. The example keeps the loan to show a record whose loan exceeds its sizing limits and says so.

**Key flag:** the 1.109x amortizing coverage is also below the 1.20x validation warning band; it is above the 1.0x error band. Lender conversations should explore 24-month IO as a primary ask.

```json uw:section=debt_structure source=manual ts=2026-04-24T09:45:00Z v=1 confidence=high
{
  "_meta": {
    "section": "debt_structure",
    "provenance": {
      "source": "manual",
      "resolution": "user_input",
      "actor": "analyst",
      "agent_id": "wizard",
      "agent_version": "4.0.0",
      "timestamp": "2026-04-24T09:45:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [
        "dscr_warning_amortizing"
      ],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    }
  },
  "_notes": "Ask Javelina Commercial Bank about 24mo IO — their current sheet shows 24mo IO available on multifamily <$7.5M. Would push amortizing DSCR risk past year 2 rent growth.",
  "loan_amount": 5040000,
  "ltv_basis": "purchase-price",
  "loan_purpose": "acquisition",
  "loan_type": "conventional",
  "rate_type": "fixed",
  "interest_rate": 0.05875,
  "rate_index": "fixed",
  "rate_spread_bps": null,
  "rate_floor_pct": null,
  "note_rate_at_close": 0.05875,
  "amortization_years": 30,
  "loan_term_years": 5,
  "io_period_months": 12,
  "balloon_year": 5,
  "balloon_payment_est": 4762722,
  "recourse": "partial",
  "prepayment_type": "stepdown",
  "prepayment_schedule": "5-4-3-2-1",
  "origination_fee_pct": 0.01,
  "exit_fee_pct": null,
  "lender_name": "Javelina Commercial Bank",
  "lender_type": "bank",
  "coverage_period": {"start": "2026-07-01", "end_exclusive": "2027-07-01", "point_in_time": "closing"},
  "amortizing_sizing_annual_debt_service": 357762.04,
  "annual_debt_service": 296100,
  "monthly_debt_service": 29813.50,
  "sizing_metrics": {
    "ltv": 0.7,
    "dscr_noi": [{"value": 1.109, "dscr_debt_service": "amortizing-constant"}, {"value": 1.340, "dscr_debt_service": "actual"}],
    "debt_yield_noi": [{"value": 0.0787, "balance": "loan-at-close"}],
    "inplace": {
      "coverage_period": {"start": "2025-01-01", "end_exclusive": "2026-01-01", "point_in_time": "closing"},
      "dscr_noi": [{"value": 1.152, "dscr_debt_service": "amortizing-constant"}],
      "debt_yield_noi": [{"value": 0.0818, "balance": "loan-at-close"}]
    },
    "binding_constraint": "debt_yield_noi",
    "max_loan_at_ltv": 5040000,
    "max_loan_at_dscr": 4470101,
    "max_loan_at_debt_yield": 4407056,
    "headroom_ltv_bps": 0,
    "headroom_dscr": -0.141,
    "headroom_debt_yield_bps": -113
  },
  "covenants": [
    {
      "type": "min_dscr",
      "threshold": "1.10x (tested annually against trailing 12-month NOI)",
      "test_frequency": "annual",
      "cure_period_days": 90,
      "remedy_cascade": "Notice → 90-day cure → cash trap if uncured → default at 1.00x"
    },
    {
      "type": "min_occupancy",
      "threshold": "85% physical occupancy",
      "test_frequency": "quarterly",
      "cure_period_days": 60,
      "remedy_cascade": "Notice → 60-day cure period"
    }
  ]
}
```

---

## Sources & Uses {#sources_uses}

```json uw:section=sources_uses source=system/calculations.ts ts=2026-04-24T11:07:00Z v=1 confidence=high
{
  "_meta": {
    "section": "sources_uses",
    "provenance": {
      "source": "system/calculations.ts",
      "actor": "system",
      "agent_id": "engine",
      "agent_version": "3.2.1",
      "timestamp": "2026-04-24T11:07:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    },
    "integrity": {
      "input_hash": "sha256:f7e8d9c0b1a2",
      "parent_hash": null
    }
  },
  "_notes": null,
  "total_project_cost": 7440000,
  "sources": {
    "senior_loan": 5040000,
    "mezzanine_debt": null,
    "preferred_equity": null,
    "equity_sponsor": 2400000,
    "equity_lp": null,
    "seller_financing": null,
    "government_grant": null,
    "tax_credit_equity": null,
    "other": null,
    "total": 7440000
  },
  "uses": {
    "purchase_price": 7200000,
    "closing_costs": {
      "broker_commission": 0,
      "title_insurance": 28000,
      "transfer_taxes": 21600,
      "legal_fees": 15000,
      "due_diligence": 12000,
      "loan_origination_fee": 50400,
      "appraisal": 4500,
      "environmental": 2800,
      "survey": 2500,
      "inspection": 2200,
      "other": 0,
      "total": 139000
    },
    "other_reserves": 5000,
    "total": 7440000,
    "escrows": [
      {
        "name": "operating",
        "upfront": 96000
      }
    ]
  },
  "equity_metrics": {
    "equity_total": 2400000,
    "equity_pct_of_cost": 0.3226,
    "equity_per_unit": 50000,
    "equity_per_sqft": 58,
    "loan_to_cost": 0.6774
  },
  "sources_uses_balanced": true
}
```

---

## DCF & Hold Period {#dcf}

5-year hold. Revenue growth 3%/yr, expenses 2.5%/yr. Exit at 6.0% cap rate (50bps above going-in) applied to year-6 NOI. Levered IRR of 6.57% reflects the stabilized, income-oriented nature of this investment — this is not a value-add play.

| Year | EGI | OpEx | NOI | Debt Service | Levered CF | CoC |
|---|---|---|---|---|---|---|
| 1 (IO) | $630,936 | $234,301 | $396,635 | $296,100 | $100,535 | 4.19% |
| 2 | $649,864 | $240,159 | $409,705 | $357,762 | $51,943 | 2.16% |
| 3 | $669,360 | $246,163 | $423,197 | $357,762 | $65,435 | 2.73% |
| 4 | $689,441 | $252,317 | $437,124 | $357,762 | $79,362 | 3.31% |
| 5 | $710,124 | $258,625 | $451,499 | $357,762 | $93,737 | 3.91% |

**Exit:** Year-6 NOI $466,337.67 ÷ 6.0% = $7,772,294.53 gross, $7,616,848.64 after sale costs. The sale repays the $4,762,722 loan balance; net proceeds to equity $2,854,126.64.
**Levered IRR:** 6.57% | **Equity Multiple:** 1.35x

```json uw:section=dcf source=system/dcfEngine.ts ts=2026-04-24T11:10:00Z v=1 confidence=high
{
  "_meta": {
    "section": "dcf",
    "provenance": {
      "source": "system/dcfEngine.ts",
      "actor": "system",
      "agent_id": "engine",
      "agent_version": "3.2.1",
      "timestamp": "2026-04-24T11:10:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    },
    "integrity": {
      "input_hash": "sha256:f7e8d9c0b1a2",
      "parent_hash": null
    }
  },
  "_notes": "Annual cash flows are displayed to dollars; returns use those stated flows and the cent-rounded sale. Unlevered initial outlay is $7,389,600, excluding the $50,400 loan origination fee from total project cost; financing costs belong only to the levered flow (RFC 0092). Total equity distributions include all five operating distributions plus net sale proceeds; payback is operating-only and is not reached during the hold. Sensitivity: the legacy rent_growth_axis varies all EGI, including other income; EGI_t = 630936 * (1 + growth)^(t - 1); OpEx_t = 234301 * 1.025^(t - 1). Debt service, balances, initial equity and sale-cost rate stay fixed. Terminal NOI is year 6; sale = NOI_6 / exit cap; selling costs are 2%. Annual sensitivity flows use unrounded growth; the base agrees with the dollar-displayed base within its last stated digit.",
  "hold_period_years": 5,
  "analysis_start_date": "2026-07-01",
  "assumptions": {
    "revenue_growth_rate": 0.03,
    "expense_growth_rate": 0.025,
    "exit_cap_rate": 0.06,
    "exit_cap_rate_source": "going_in_plus_50bps_expansion",
    "exit_cap_spread_over_going_in_bps": 50,
    "disposition_costs_pct": 0.02,
    "discount_rate": 0.07,
    "going_in_cap_rate": 0.0551
  },
  "annual_cash_flows": [
    {
      "year": 1,
      "gross_potential_rent": 655200,
      "effective_gross_income": 630936,
      "total_expenses": 234301,
      "net_operating_income": 396635,
      "annual_debt_service": 296100,
      "net_cash_flow_levered": 100535,
      "net_cash_flow_unlevered": 396635,
      "cash_on_cash_return": 0.0419,
      "cumulative_equity_invested": 2400000,
      "loan_balance_eoy": 5040000
    },
    {
      "year": 2,
      "gross_potential_rent": 674856,
      "effective_gross_income": 649864,
      "total_expenses": 240159,
      "net_operating_income": 409705,
      "annual_debt_service": 357762.04,
      "net_cash_flow_levered": 51942.96,
      "net_cash_flow_unlevered": 409705,
      "cash_on_cash_return": 0.0216,
      "cumulative_equity_invested": 2400000,
      "loan_balance_eoy": 4976650
    },
    {
      "year": 3,
      "gross_potential_rent": 695101,
      "effective_gross_income": 669360,
      "total_expenses": 246163,
      "net_operating_income": 423197,
      "annual_debt_service": 357762.04,
      "net_cash_flow_levered": 65434.96,
      "net_cash_flow_unlevered": 423197,
      "cash_on_cash_return": 0.0273,
      "cumulative_equity_invested": 2400000,
      "loan_balance_eoy": 4909477
    },
    {
      "year": 4,
      "gross_potential_rent": 715954,
      "effective_gross_income": 689441,
      "total_expenses": 252317,
      "net_operating_income": 437124,
      "annual_debt_service": 357762.04,
      "net_cash_flow_levered": 79361.96,
      "net_cash_flow_unlevered": 437124,
      "cash_on_cash_return": 0.0331,
      "cumulative_equity_invested": 2400000,
      "loan_balance_eoy": 4838249
    },
    {
      "year": 5,
      "gross_potential_rent": 737432,
      "effective_gross_income": 710124,
      "total_expenses": 258625,
      "net_operating_income": 451499,
      "annual_debt_service": 357762.04,
      "net_cash_flow_levered": 93736.96,
      "net_cash_flow_unlevered": 451499,
      "cash_on_cash_return": 0.0391,
      "cumulative_equity_invested": 2400000,
      "loan_balance_eoy": 4762722
    }
  ],
  "exit_analysis": {
    "exit_year": 5,
    "exit_noi": 466337.67165406,
    "exit_cap_rate": 0.06,
    "exit_value_gross": 7772294.53,
    "disposition_costs": 155445.89,
    "exit_value_net": 7616848.64,
    "loan_balance_at_exit": 4762722,
    "net_proceeds_to_equity": 2854126.64,
    "exit_value_per_unit": 161923,
    "exit_value_per_sqft": 187.74
  },
  "returns": {
    "levered_irr": 0.0657,
    "unlevered_irr": 0.0625,
    "unlevered_initial_outlay": 7389600,
    "equity_multiple": 1.35,
    "avg_cash_on_cash": 0.0326,
    "total_equity_distributions": 3245138.48,
    "npv": -44927.78,
    "discount_rate_used": 0.07,
    "payback_period_years": null
  },
  "sensitivity_matrix": {
    "exit_cap_rate_axis": [
      0.05,
      0.055,
      0.06,
      0.065,
      0.07
    ],
    "rent_growth_axis": [
      0.01,
      0.02,
      0.03,
      0.04,
      0.05
    ],
    "irr_grid": [
      [
        0.0687,
        0.1136,
        0.1538,
        0.1905,
        0.2244
      ],
      [
        0.0161,
        0.0658,
        0.1093,
        0.1484,
        0.1842
      ],
      [
        -0.0383,
        0.0179,
        0.0657,
        0.1078,
        0.1458
      ],
      [
        -0.0968,
        -0.0314,
        0.0221,
        0.0679,
        0.1085
      ],
      [
        -0.1634,
        -0.0838,
        -0.0227,
        0.028,
        0.0719
      ]
    ]
  }
}
```

---

## Stress Tests {#stress_tests}

The 1.00x coverage and 7% debt-yield levels in this section are stress floors: the levels below which a scenario is marked as failing. They are not this example's sizing limits (70%, 1.25x, 9%), which the debt section states. Coverage here is on the amortizing payment of $357,762.04.

```json uw:section=stress_tests source=system/calculations.ts ts=2026-04-24T11:12:00Z v=1 confidence=high
{
  "_meta": {
    "section": "stress_tests",
    "provenance": {
      "source": "system/calculations.ts",
      "actor": "system",
      "agent_id": "engine",
      "agent_version": "3.2.1",
      "timestamp": "2026-04-24T11:12:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [
        "moderate_stress_fails_dscr"
      ],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    },
    "integrity": {
      "input_hash": "sha256:f7e8d9c0b1a2",
      "parent_hash": null
    }
  },
  "_notes": "The 1.00x and 7% thresholds are stress floors, not sizing limits. Mild, moderate and severe stress scenarios fall below the 1.00x floor. This is consistent with the tight base case DSCR. Discuss with lender.",
  "base_dscr": 1.109,
  "base_debt_yield": 0.0787,
  "base_noi": 396635,
  "scenarios": [
    {
      "name": "base_case",
      "label": "Base Case",
      "revenue_shock_pct": 0,
      "expense_shock_pct": 0,
      "rate_shock_bps": 0,
      "cap_rate_expansion_bps": null,
      "resulting_egi": 630936,
      "resulting_opex": 234301,
      "resulting_noi": 396635,
      "resulting_debt_service": 357762.04,
      "resulting_dscr": 1.109,
      "resulting_debt_yield": 0.0787,
      "resulting_ltv": 0.7,
      "resulting_exit_value": null,
      "passes_dscr_minimum": true,
      "minimum_dscr_threshold": 1,
      "passes_debt_yield_minimum": true,
      "minimum_debt_yield_threshold": 0.07
    },
    {
      "name": "mild_stress",
      "label": "Mild Stress (-10% Rev, +5% Exp)",
      "revenue_shock_pct": -0.1,
      "expense_shock_pct": 0.05,
      "rate_shock_bps": 0,
      "cap_rate_expansion_bps": null,
      "resulting_egi": 567842,
      "resulting_opex": 246016,
      "resulting_noi": 321826,
      "resulting_debt_service": 357762.04,
      "resulting_dscr": 0.9,
      "resulting_debt_yield": 0.0639,
      "resulting_ltv": null,
      "resulting_exit_value": null,
      "passes_dscr_minimum": false,
      "minimum_dscr_threshold": 1,
      "passes_debt_yield_minimum": false,
      "minimum_debt_yield_threshold": 0.07
    },
    {
      "name": "moderate_stress",
      "label": "Moderate Stress (-20% Rev, +10% Exp)",
      "revenue_shock_pct": -0.2,
      "expense_shock_pct": 0.1,
      "rate_shock_bps": 0,
      "cap_rate_expansion_bps": 100,
      "resulting_egi": 504749,
      "resulting_opex": 257731,
      "resulting_noi": 247018,
      "resulting_debt_service": 357762.04,
      "resulting_dscr": 0.69,
      "resulting_debt_yield": 0.049,
      "resulting_ltv": null,
      "resulting_exit_value": null,
      "passes_dscr_minimum": false,
      "minimum_dscr_threshold": 1,
      "passes_debt_yield_minimum": false,
      "minimum_debt_yield_threshold": 0.07
    },
    {
      "name": "severe_stress",
      "label": "Severe Stress (-30% Rev, +15% Exp)",
      "revenue_shock_pct": -0.3,
      "expense_shock_pct": 0.15,
      "rate_shock_bps": 0,
      "cap_rate_expansion_bps": 200,
      "resulting_egi": 441655,
      "resulting_opex": 269446,
      "resulting_noi": 172209,
      "resulting_debt_service": 357762.04,
      "resulting_dscr": 0.481,
      "resulting_debt_yield": 0.0342,
      "resulting_ltv": null,
      "resulting_exit_value": null,
      "passes_dscr_minimum": false,
      "minimum_dscr_threshold": 1,
      "passes_debt_yield_minimum": false,
      "minimum_debt_yield_threshold": 0.07
    }
  ],
  "break_even": {
    "break_even_occupancy_pct": 0.857,
    "break_even_rent_per_unit_monthly": 1031,
    "break_even_rent_per_sqft_annually": null,
    "current_vs_breakeven_occupancy_cushion": 0.08,
    "current_vs_breakeven_rent_cushion_pct": 0.01
  },
  "rate_sensitivity": null
}
```

---

## Market Analysis {#market_analysis}

The Glendale/West Phoenix submarket is a supply-constrained, workforce-renter market with vacancy below the Phoenix metro average. Rent growth has moderated from 2021–2022 peaks but remains positive at ~3% annually. New supply pipeline is concentrated in the Scottsdale and Tempe corridors — not meaningful competition at this price point. Cap rates for B-class multifamily in this submarket have stabilized in the 5.25–5.75% range after the 2023–2024 correction.

```json uw:section=market_analysis source=agent/market-analyst ts=2026-04-24T12:30:00Z v=1 confidence=medium
{
  "_meta": {
    "section": "market_analysis",
    "provenance": {
      "source": "agent/market-analyst",
      "actor": "system",
      "agent_id": "market-analyst",
      "agent_version": "1.0.0",
      "timestamp": "2026-04-24T12:30:00Z",
      "notes": "Market data from web search; Mesquite Market Data feed not connected. Recommend Mesquite Market Data validation before credit committee."
    },
    "quality": {
      "confidence": "medium",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    }
  },
  "_notes": null,
  "market": "Phoenix Metro",
  "submarket": "Glendale / West Phoenix",
  "market_tier": "2",
  "data_as_of": "2026-04-01",
  "data_sources": [
    "Mesquite Market Data Q1 2026 Phoenix Market Report (secondary)",
    "Saguaro Capital Advisors Phoenix Multifamily Outlook 2026",
    "Palo Verde Brokerage Phoenix Multifamily 2026"
  ],
  "vacancy": {
    "current_rate": 0.048,
    "prior_year_rate": 0.051,
    "yoy_change_bps": -30,
    "trend": "improving",
    "source": "Mesquite Market Data Q1 2026"
  },
  "rents": {
    "avg_asking_per_unit": 1195,
    "avg_asking_per_sqft": 1.44,
    "yoy_rent_growth_pct": 0.029,
    "trend": "moderate",
    "by_unit_type": [
      {
        "unit_type": "1BR/1BA",
        "avg_asking_rent": 1095,
        "vs_subject_rent": 45
      },
      {
        "unit_type": "2BR/2BA",
        "avg_asking_rent": 1295,
        "vs_subject_rent": 70
      }
    ]
  },
  "supply": {
    "units_under_construction": 420,
    "units_planned_12mo": 180,
    "units_planned_24mo": 320,
    "pct_of_existing_stock": 0.018,
    "major_projects": [
      "Camelback Commons (148 units, est. delivery Q3 2026)",
      "Stadium View Apts (272 units, est. Q1 2027)"
    ],
    "supply_assessment": "moderate"
  },
  "demand": {
    "net_absorption_trailing_12mo": 680,
    "employment_growth_pct": 0.024,
    "population_growth_pct": 0.019,
    "major_employers": [
      "Ridgeline Westside Medical Center",
      "Copperleaf Mutual Insurance",
      "Lodestar Financial Services",
      "Bluesage Health"
    ],
    "demand_drivers": [
      "healthcare employment growth",
      "westside Phoenix population expansion",
      "affordability relative to Scottsdale/Tempe"
    ],
    "outlook": "positive"
  },
  "cap_rates": {
    "range_low": 0.0525,
    "range_mid": 0.0551,
    "range_high": 0.06,
    "trend": "stable",
    "source": "Saguaro Capital Advisors / Palo Verde Brokerage Q1 2026"
  },
  "comparable_sales": [
    {
      "address": "4820 N Brittlebush Mesa Ave, Glendale AZ",
      "property_name": "Desert View Apts",
      "sale_date": "2026-01",
      "units_or_sqft": 52,
      "year_built": 1984,
      "sale_price": 7540000,
      "price_per_unit": 145000,
      "price_per_sqft": 168,
      "cap_rate": 0.0558,
      "distance_miles": 1.8,
      "notes": "B-class garden, similar vintage, 94% occupancy at sale"
    },
    {
      "address": "2250 W Coyote Bend Rd, Phoenix AZ",
      "property_name": "Bethany Gardens",
      "sale_date": "2025-11",
      "units_or_sqft": 64,
      "year_built": 1991,
      "sale_price": 9600000,
      "price_per_unit": 150000,
      "price_per_sqft": 171,
      "cap_rate": 0.0541,
      "distance_miles": 2.4,
      "notes": "Larger but similar quality and vintage"
    },
    {
      "address": "5540 N Tumbleweed Flats Ave, Glendale AZ",
      "property_name": "Westwood Place",
      "sale_date": "2025-08",
      "units_or_sqft": 36,
      "year_built": 1979,
      "sale_price": 4680000,
      "price_per_unit": 130000,
      "price_per_sqft": 155,
      "cap_rate": 0.0612,
      "distance_miles": 0.9,
      "notes": "Older vintage, lower quality — represents floor"
    }
  ],
  "comparable_rentals": [
    {
      "property_name": "Camelback Village Apts",
      "address": "4200 W Palisade Wash Rd",
      "units": 60,
      "unit_type": "1BR/1BA",
      "asking_rent_per_unit": 1095,
      "asking_rent_per_sqft": 1.46,
      "occupancy_pct": 0.95,
      "year_built": 1989,
      "distance_miles": 0.6,
      "concessions": "None"
    },
    {
      "property_name": "Glendale Palms",
      "address": "6700 N Desert Lark Ave",
      "units": 80,
      "unit_type": "2BR/2BA",
      "asking_rent_per_unit": 1310,
      "asking_rent_per_sqft": 1.4,
      "occupancy_pct": 0.938,
      "year_built": 1993,
      "distance_miles": 1.1,
      "concessions": "None"
    }
  ],
  "market_risk_rating": "moderate",
  "market_narrative": "The Glendale/West Phoenix multifamily submarket is a functionally stable, supply-constrained workforce housing corridor. Vacancy at 4.8% is 80bps below the broader Phoenix metro average of 5.6%, supported by strong healthcare and services employment anchors. Rent growth has normalized to 2.9% annually following the post-pandemic correction, with forward projections of 2.5-3.5% annually through 2028. New supply is below 2% of existing stock annually, concentrated in luxury product at higher price points that competes minimally with this asset. Cap rates have stabilized in the 5.25-6.00% range following the 2023-2024 correction from compressed levels. The primary risk is elevated Phoenix metro-wide supply deliveries in 2026-2027 creating headline noise, but the specific Glendale workforce segment is insulated by its price point."
}
```

---

## Borrower & Sponsor {#borrower_sponsor}

Single-principal LLC, 14 years of CRE experience, 6 assets under management. Financial strength is adequate — NW-to-loan ratio above policy minimum, liquidity slightly below preferred threshold but within range given 0 existing loan exposure on the subject entity.

```json uw:section=borrower_sponsor source=manual ts=2026-04-24T09:30:00Z v=1 confidence=medium
{
  "_meta": {
    "section": "borrower_sponsor",
    "provenance": {
      "source": "manual",
      "resolution": "user_input",
      "actor": "analyst",
      "agent_id": "wizard",
      "agent_version": "4.0.0",
      "timestamp": "2026-04-24T09:30:00Z",
      "notes": "Figures are PFS-stated. CPA letter requested, expected before end of DD period."
    },
    "quality": {
      "confidence": "medium",
      "human_review_required": true,
      "flags": [
        "pfs_not_verified",
        "liquidity_to_loan_ratio_below_preferred"
      ],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    }
  },
  "_notes": "Liquidity ratio is 9.5% vs 10% preferred minimum — marginal. CPA verification will either clear or flag.",
  "principals": [
    {
      "name": "James Camelback",
      "role": "managing_member",
      "ownership_pct": 1,
      "is_guarantor": true,
      "is_key_man": true,
      "net_worth_stated": 8400000,
      "liquid_assets_stated": 480000,
      "contingent_liabilities_stated": 0,
      "years_cre_experience": 14,
      "pfs_received": true,
      "tax_returns_received": false,
      "figures_verified": false,
      "verification_basis": "pfs_stated"
    }
  ],
  "financial_summary": {
    "global_net_worth": 8400000,
    "global_liquidity": 480000,
    "nw_to_loan_ratio": 1.667,
    "nw_to_loan_policy_min": 1,
    "liquidity_to_loan_ratio": 0.095,
    "liquidity_to_loan_policy_min": 0.1,
    "global_debt_service_annual": 312000,
    "global_dscr": 2.14,
    "all_figures_verified": false,
    "unverified_flag": true
  },
  "real_estate_portfolio": {
    "total_properties": 6,
    "total_value_stated": 12600000,
    "total_debt_stated": 7200000,
    "implied_equity": 5400000,
    "portfolio_ltv": 0.571,
    "asset_classes_managed": [
      "multifamily",
      "single_family_rental"
    ],
    "markets_active_in": [
      "Phoenix Metro",
      "Tucson"
    ]
  },
  "track_record": {
    "deals_completed": 8,
    "total_deal_volume": 18000000,
    "avg_hold_period_years": 5,
    "similar_asset_class_experience": true,
    "similar_market_experience": true,
    "deals_in_default_or_loss": 0,
    "summary_narrative": "14 years acquiring and managing B-class multifamily in Phoenix and Tucson metro. 8 completed acquisitions with no defaults or losses. Currently managing 6 properties totaling 180 units. Clean operating history."
  },
  "entity_structure_flags": [],
  "key_man_risk_flag": true,
  "sponsor_narrative": "James Camelback is an experienced Phoenix metro multifamily operator with 14 years in the market and a clean track record across 8 acquisitions. His portfolio is concentrated in B-class garden-style multifamily — the same product as the subject — giving him directly applicable experience. The single-principal LLC structure presents standard key-man risk, mitigated by the stabilized nature of the asset and straightforward operations."
}
```

---

## Due Diligence {#due_diligence}

Due diligence in process. Appraisal and Phase I ordered. Title commitment received — clean. Inspection scheduled for next week.

```json uw:section=due_diligence source=manual ts=2026-04-24T09:50:00Z v=1 confidence=medium
{
  "_meta": {
    "section": "due_diligence",
    "provenance": {
      "source": "manual",
      "actor": "analyst",
      "agent_id": "user",
      "agent_version": null,
      "timestamp": "2026-04-24T09:50:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "medium",
      "human_review_required": true,
      "flags": [
        "appraisal_pending",
        "phase1_pending",
        "inspection_pending"
      ],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    }
  },
  "_notes": null,
  "appraisal": {
    "received": false,
    "appraiser_name": "Southwest Valuation Group",
    "appraiser_cert_no": null,
    "firm": "Southwest Valuation Group",
    "on_approved_vendor_list": null,
    "effective_date": null,
    "report_date": null,
    "as_is_value": null,
    "as_stabilized_value": null,
    "as_complete_value": null,
    "cap_rate_applied": null,
    "income_approach_noi": null,
    "sales_comp_indicated_value": null,
    "extraordinary_assumptions": [],
    "hypothetical_conditions": [],
    "exposure_time_months": null,
    "marketing_time_months": null,
    "uspap_compliant": null,
    "within_policy_age": null,
    "policy_max_age_months": 12,
    "adequacy_rating": "not_reviewed",
    "flags": [
      "ordered_2026-04-22_expected_2026-05-12"
    ]
  },
  "environmental": {
    "phase1_received": false,
    "phase2_received": false,
    "consultant_name": "AZ Environmental Consultants",
    "firm": "AZ Environmental Consultants",
    "phase1_report_date": null,
    "phase2_report_date": null,
    "rec_count": null,
    "rec_descriptions": [],
    "hrec_count": null,
    "crec_count": null,
    "vec_flag": false,
    "regulatory_database_hits": null,
    "phase2_recommended": null,
    "phase2_reason": null,
    "remediation_required": false,
    "remediation_cost_est": null,
    "clearance_status": "not_reviewed",
    "flags": [
      "ordered_2026-04-23_expected_2026-05-07"
    ]
  },
  "title": {
    "commitment_received": true,
    "effective_date": "2026-04-20",
    "title_company": "Copper Basin Title Agency",
    "commitment_amount": 7200000,
    "existing_liens": [],
    "schedule_b_exceptions": [
      "Standard utility easements along north and east boundaries",
      "CC&Rs recorded 1987 — reviewed, no material restrictions"
    ],
    "material_exceptions": [],
    "required_endorsements": [
      "ALTA 9 — Restrictions, Encroachments, Minerals",
      "ALTA 17 — Access"
    ],
    "property_tax_current": true,
    "mechanic_liens_present": false,
    "judgment_liens_present": false,
    "deed_restrictions": [],
    "easements": [
      "Utility easement 5ft along north boundary",
      "Utility easement 5ft along east boundary"
    ],
    "clearance_status": "clear"
  },
  "survey": {
    "received": false,
    "survey_date": null,
    "surveyor": null,
    "survey_type": "alta",
    "encroachments_found": null,
    "easements_noted": [],
    "setback_issues": null,
    "parking_count_confirmed": null,
    "lot_size_sqft_confirmed": null,
    "clearance_status": "not_reviewed"
  },
  "inspection": {
    "received": false,
    "inspector": "Pacific Building Inspection",
    "firm": "Pacific Building Inspection",
    "inspection_date": null,
    "building_systems_assessed": [],
    "deferred_maintenance_est": null,
    "immediate_needs": [],
    "short_term_needs_0_3yr": [],
    "long_term_needs_3_10yr": [],
    "major_system_remaining_life": {
      "roof_years": null,
      "hvac_years": null,
      "plumbing_years": null,
      "electrical_years": null,
      "elevators_years": null
    },
    "clearance_status": "not_reviewed"
  },
  "seismic": {
    "required": false,
    "received": false,
    "pml_pct": null,
    "clearance_status": "not_reviewed"
  },
  "checklist": {
    "total_items_required": 8,
    "items_received": 1,
    "items_outstanding": [
      "appraisal",
      "phase_1_environmental",
      "survey",
      "inspection",
      "cpa_letter_borrower",
      "2yr_tax_returns",
      "operating_statements_2yr"
    ],
    "blocking_items": [
      "appraisal",
      "phase_1_environmental"
    ],
    "ready_to_close": false
  }
}
```

---

## Risk Assessment {#risk_assessment}

*Pending — risk rating not yet run. Preliminary assessment below based on analyst review.*

The deal presents a moderate risk profile. The asset is stabilized with no significant deferred maintenance, in a functionally strong submarket with positive demand fundamentals. The primary structural risk is the tight amortizing DSCR (1.11x) — a 10% revenue decline would breach the 1.0x floor, leaving no debt service coverage cushion in a stress scenario. The management transition risk during the first 6-12 months post-close is the most likely near-term operational challenge.

```json uw:section=risk_assessment superseded=true source=manual ts=2026-04-24T14:00:00Z v=1 confidence=low
{
  "_meta": {
    "section": "risk_assessment",
    "provenance": {
      "source": "manual",
      "actor": "analyst",
      "agent_id": "user",
      "agent_version": null,
      "timestamp": "2026-04-24T14:00:00Z",
      "notes": "Run the risk rating before credit committee submission."
    },
    "quality": {
      "confidence": "low",
      "human_review_required": true,
      "flags": [
        "preliminary_analyst_only_L6_not_run"
      ],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": true
    }
  },
  "_notes": "PRELIMINARY — not suitable for credit submission. Run the full risk rating.",
  "scoring_model_version": null,
  "component_scores": {
    "property": {
      "score": null,
      "max_score": 10,
      "weight": 0.25,
      "sub_factors": {},
      "strengths": [
        "functional condition",
        "2023 common area renovation",
        "infill location"
      ],
      "weaknesses": [
        "1987 vintage",
        "aging unit interiors"
      ],
      "rationale": null
    },
    "market": {
      "score": null,
      "max_score": 10,
      "weight": 0.2,
      "sub_factors": {},
      "strengths": [
        "sub-5% vacancy",
        "positive demand drivers",
        "limited supply at price point"
      ],
      "weaknesses": [
        "metro-wide supply pipeline elevated 2026-2027"
      ],
      "rationale": null
    },
    "borrower": {
      "score": null,
      "max_score": 10,
      "weight": 0.25,
      "sub_factors": {},
      "strengths": [
        "14yr experience",
        "same asset class/market",
        "clean track record"
      ],
      "weaknesses": [
        "single principal key-man",
        "liquidity marginally below preferred threshold",
        "unverified PFS"
      ],
      "rationale": null
    },
    "loan_structure": {
      "score": null,
      "max_score": 10,
      "weight": 0.3,
      "sub_factors": {},
      "strengths": [
        "70% LTV — at policy maximum but not exceeding",
        "5yr fixed rate — no floating rate risk"
      ],
      "weaknesses": [
        "DSCR 1.11x at amortizing — tight",
        "mild stress fails 1.0x threshold"
      ],
      "rationale": null
    }
  },
  "composite_score": null,
  "composite_rating_1_to_10": null,
  "regulatory_rating": null,
  "top_risks": [
    "Amortizing DSCR of 1.11x — mild revenue stress fails debt coverage",
    "Management transition in months 1-12 post-close — vacancy risk",
    "Unverified borrower financial statements",
    "Appraisal not yet received — LTV assumption based on purchase price"
  ],
  "top_mitigants": [
    "Strong submarket vacancy (4.8%) provides revenue floor",
    "IO period year 1 provides buffer while management transition occurs",
    "Loss-to-lease creates organic NOI growth path without capex",
    "Clean title, no existing debt, motivated seller"
  ],
  "risk_narrative": null,
  "recommendation": "pending_human_review",
  "conditions": [],
  "decline_reasons": [],
  "policy_exceptions_required": ["Proposed $5,040,000 loan: 1.109x amortizing coverage and 7.87% debt yield are below the 1.25x and 9% limits; reduce the loan to $4,400,000 or less, or obtain a signed exception."],
  "approval_authority_required": null,
  "status": "draft",
  "human_review_required": true
}
```

---

## Compliance {#compliance}

```json uw:section=compliance source=agent/compliance-reviewer ts=2026-04-24T13:00:00Z v=1 confidence=high
{
  "_meta": {
    "section": "compliance",
    "provenance": {
      "source": "agent/compliance-reviewer",
      "actor": "system",
      "agent_id": "compliance-reviewer",
      "agent_version": "1.0.0",
      "timestamp": "2026-04-24T13:00:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    }
  },
  "_notes": null,
  "hvcre": {
    "classification": "non_hvcre",
    "contributing_capital_test_met": true,
    "ltv_within_regulatory_limits": true,
    "pre_sold_leased_pct": null,
    "one_to_four_family_exclusion": false,
    "risk_weight_pct": 100,
    "regulatory_citation": "12 CFR 3.2 — HVCRE ADC definition; stabilized acquisition not subject to HVCRE",
    "rationale": "Permanent acquisition loan on stabilized asset — not ADC. HVCRE does not apply."
  },
  "cra": {
    "eligible": true,
    "census_tract": "04013-408500",
    "census_tract_income_category": "moderate",
    "majority_minority_tract": true,
    "lmi_census_tract": true,
    "small_business_loan_eligible": false,
    "cra_category": "Community Development — affordable housing in LMI tract"
  },
  "bsa_aml": {
    "ofac_sdn_clear": true,
    "fincen_314a_clear": true,
    "pep_flags": [],
    "anonymous_structure_flag": false,
    "foreign_ownership_flag": false,
    "high_risk_geography_flag": false,
    "structuring_indicators": [],
    "overall_bsa_risk": "low",
    "escalation_required": false,
    "escalation_reason": null
  },
  "fair_lending": {
    "review_triggered": false,
    "trigger_reasons": [],
    "pricing_variance_flag": false,
    "appraisal_bias_flag": false,
    "compliance_officer_review_required": false
  },
  "concentration": {
    "cre_total_pct_of_capital": null,
    "construction_pct_of_capital": null,
    "single_borrower_pct_of_tier1": null,
    "geographic_concentration_flag": false,
    "asset_class_concentration_flag": false,
    "within_all_concentration_limits": null,
    "nearest_limit_headroom_pct": null
  },
  "policy_exceptions": ["Proposed $5,040,000 loan: 1.109x amortizing coverage and 7.87% debt yield are below the 1.25x and 9% limits; reduce the loan to $4,400,000 or less, or obtain a signed exception."]
}
```

---

## Assumptions {#assumptions}

```json uw:section=assumptions source=system/calculations.ts ts=2026-04-24T11:15:00Z v=1 confidence=high
{
  "_meta": {
    "section": "assumptions",
    "provenance": {
      "source": "system/calculations.ts",
      "actor": "system",
      "agent_id": "engine",
      "agent_version": "3.2.1",
      "timestamp": "2026-04-24T11:15:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    },
    "integrity": {
      "input_hash": "sha256:f7e8d9c0b1a2",
      "parent_hash": null
    }
  },
  "_notes": null,
  "assumptions": [
    {
      "key": "vacancy_rate",
      "label": "Vacancy / Credit Loss Rate",
      "section": "noi_model",
      "category": "income",
      "value": 0.07,
      "unit": "pct",
      "source": "underwritten",
      "source_detail": "Normalized to 7% vs T-12 actual 5%; submarket avg 4.8%; haircut for management transition",
      "agent": "engine",
      "timestamp": "2026-04-24T11:05:00Z",
      "confidence": "medium",
      "is_overridden": false,
      "original_value": null,
      "override_rationale": null,
      "linked_to_policy": false,
      "policy_threshold": null
    },
    {
      "key": "management_fee_pct",
      "label": "Management Fee % of EGI",
      "section": "noi_model",
      "category": "expense",
      "value": 0.055,
      "unit": "pct",
      "source": "user_override",
      "source_detail": "New management agreement in negotiation; market rate 5-6%; T-12 was 10%",
      "agent": null,
      "timestamp": "2026-04-24T09:45:00Z",
      "confidence": "high",
      "is_overridden": true,
      "original_value": 0.1,
      "override_rationale": "T-12 management fee at 10% is above market; new PM contracted at 5.5%",
      "linked_to_policy": false,
      "policy_threshold": null
    },
    {
      "key": "real_estate_taxes",
      "label": "Real Estate Taxes (Annual)",
      "section": "noi_model",
      "category": "expense",
      "value": 58000,
      "unit": "dollar",
      "source": "agent_computed",
      "source_detail": "Buyer's conservative allowance, about 0.8% of price.",
      "agent": "noi-adjuster",
      "timestamp": "2026-04-24T11:05:00Z",
      "confidence": "medium",
      "is_overridden": false,
      "original_value": null,
      "override_rationale": null,
      "linked_to_policy": false,
      "policy_threshold": null
    },
    {
      "key": "revenue_growth_rate",
      "label": "Annual Revenue Growth Rate",
      "section": "dcf",
      "category": "income",
      "value": 0.03,
      "unit": "pct",
      "source": "market_data",
      "source_detail": "Mesquite Market Data Q1 2026 Phoenix submarket rent growth 2.9%; rounded to 3%",
      "agent": "market-analyst",
      "timestamp": "2026-04-24T12:30:00Z",
      "confidence": "medium",
      "is_overridden": false,
      "original_value": null,
      "override_rationale": null,
      "linked_to_policy": false,
      "policy_threshold": null
    },
    {
      "key": "expense_growth_rate",
      "label": "Annual Expense Growth Rate",
      "section": "dcf",
      "category": "expense",
      "value": 0.025,
      "unit": "pct",
      "source": "scenario_default",
      "source_detail": "Scenario default: stabilized_acquisition",
      "agent": null,
      "timestamp": "2026-04-24T11:05:00Z",
      "confidence": "high",
      "is_overridden": false,
      "original_value": null,
      "override_rationale": null,
      "linked_to_policy": false,
      "policy_threshold": null
    },
    {
      "key": "exit_cap_rate",
      "label": "Exit Cap Rate",
      "section": "dcf",
      "category": "exit",
      "value": 0.06,
      "unit": "pct",
      "source": "underwritten",
      "source_detail": "Going-in cap (5.51%) + 50bps expansion. Conservative relative to market range floor of 5.25%.",
      "agent": null,
      "timestamp": "2026-04-24T11:10:00Z",
      "confidence": "medium",
      "is_overridden": false,
      "original_value": null,
      "override_rationale": null,
      "linked_to_policy": false,
      "policy_threshold": null
    },
    {
      "key": "hold_period_years",
      "label": "Hold Period (Years)",
      "section": "dcf",
      "category": "scenario",
      "value": 5,
      "unit": "years",
      "source": "wizard_input",
      "source_detail": "Wizard step 5",
      "agent": null,
      "timestamp": "2026-04-24T09:45:00Z",
      "confidence": "high",
      "is_overridden": false,
      "original_value": null,
      "override_rationale": null,
      "linked_to_policy": false,
      "policy_threshold": null
    },
    {
      "key": "replacement_reserves_per_unit",
      "label": "Replacement Reserves ($/unit/yr)",
      "section": "noi_model",
      "category": "expense",
      "value": 300,
      "unit": "dollar_per_unit",
      "source": "scenario_default",
      "source_detail": "Scenario default: stabilized_acquisition, B-class multifamily",
      "agent": null,
      "timestamp": "2026-04-24T11:05:00Z",
      "confidence": "high",
      "is_overridden": false,
      "original_value": null,
      "override_rationale": null,
      "linked_to_policy": false,
      "policy_threshold": null
    }
  ],
  "summary": {
    "total_assumptions": 8,
    "by_source": {
      "scenario_default": 2,
      "market_data": 1,
      "ai_extracted": 0,
      "user_override": 1,
      "investor_profile": 0,
      "agent_computed": 1,
      "wizard_input": 1,
      "underwritten": 2
    },
    "low_confidence_count": 0,
    "override_count": 1
  }
}
```

---

## Flags & Validation {#validation}

```json uw:section=validation source=system/financialValidityChecker ts=2026-04-24T11:16:00Z v=1 confidence=high
{
  "_meta": {
    "section": "validation",
    "provenance": {
      "source": "system/financialValidityChecker",
      "actor": "system",
      "agent_id": "engine",
      "agent_version": "3.2.1",
      "timestamp": "2026-04-24T11:16:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    },
    "integrity": {
      "input_hash": "sha256:f7e8d9c0b1a2",
      "parent_hash": null
    }
  },
  "_notes": null,
  "overall_status": "clean",
  "financial_validity": [
    {
      "flag_id": "FV-04",
      "metric": "dscr",
      "value": 1.109,
      "threshold": {
        "type": "min",
        "min": 1.2,
        "max": null
      },
      "band": "warning",
      "message": "DSCR 1.109 at quick_metrics.dscr_noi is below the warning threshold of 1.2",
      "suppressed": false,
      "suppress_reason": null
    },
    {
      "flag_id": "FV-04",
      "metric": "dscr",
      "value": 1.109,
      "threshold": {
        "type": "min",
        "min": 1.2,
        "max": null
      },
      "band": "warning",
      "message": "DSCR 1.109 at debt_structure.sizing_metrics.dscr_noi[0].value is below the warning threshold of 1.2",
      "suppressed": false,
      "suppress_reason": null
    }
  ],
  "completeness": [],
  "cross_section_consistency": [],
  "policy_flags": [],
  "human_review_items": [
    "DSCR at amortizing is 1.109x — discuss 24mo IO with lender",
    "Borrower PFS unverified — request CPA letter",
    "T-12 prepared by management company — request 2-year operating history and utility bills"
  ],
  "thresholds_used": {
    "dscr_error_below": 1,
    "dscr_warning_below": 1.2,
    "ltv_warning_above": 0.75,
    "ltv_error_above": 0.85,
    "cap_rate_warning_below": 0.03,
    "cap_rate_warning_above": 0.15,
    "vacancy_warning_below": 0.02,
    "vacancy_warning_above": 0.4,
    "opex_ratio_warning_below": 0.2,
    "opex_ratio_warning_above": 0.7,
    "irr_warning_below": 0.05,
    "irr_warning_above": 0.4,
    "annual_rent_growth_warning_above": 0.08,
    "equity_multiple_warning_below": 1,
    "equity_multiple_warning_above": 5
  }
}
```

---

## Custom Calculations {#custom_calculations}

Two supplemental metrics: true all-in yield (accounts for closing costs and reserves in the denominator) and the loan constant (useful for lender comp conversations).

```json uw:section=custom_calculations source=manual ts=2026-04-24T14:10:00Z v=1 confidence=high
{
  "_meta": {
    "section": "custom_calculations",
    "provenance": {
      "source": "manual",
      "actor": "analyst",
      "agent_id": "user",
      "agent_version": null,
      "timestamp": "2026-04-24T14:10:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    }
  },
  "_notes": null,
  "calculations": [
    {
      "calc_id": "cc_001",
      "label": "True All-In Yield",
      "description": "Cap rate on total capital deployed — NOI divided by purchase price plus all closing costs plus operating reserves. More accurate than going-in cap rate for comparing deals with different cost structures.",
      "category": "returns",
      "inputs": [
        {
          "variable": "noi",
          "label": "Underwritten NOI",
          "value": null,
          "source_ref": "noi_model.net_operating_income",
          "is_live_ref": true
        },
        {
          "variable": "purchase_price",
          "label": "Purchase Price",
          "value": null,
          "source_ref": "valuation.purchase_price",
          "is_live_ref": true
        },
        {
          "variable": "closing_costs",
          "label": "Total Closing Costs",
          "value": null,
          "source_ref": "sources_uses.uses.closing_costs.total",
          "is_live_ref": true
        },
        {
          "variable": "reserves",
          "label": "Operating Reserves",
          "value": null,
          "source_ref": "sources_uses.uses.escrows[0].upfront",
          "is_live_ref": true
        }
      ],
      "formula_description": "NOI divided by (purchase_price + closing_costs + reserves)",
      "formula_expression": "noi / (purchase_price + closing_costs + reserves)",
      "result": 0.0533,
      "result_unit": "pct",
      "result_label": "True All-In Yield",
      "result_interpretation": "5.33% vs 5.51% going-in cap rate — difference reflects closing costs and reserves diluting the effective yield. Still within acceptable range.",
      "thresholds": {
        "target": 0.055,
        "minimum": 0.05,
        "maximum": null
      },
      "passes_threshold": false,
      "status": "computed",
      "error_message": null,
      "written_by": "user",
      "timestamp": "2026-04-24T14:10:00Z",
      "notes": "Slightly below 5.5% target but acceptable given location quality."
    },
    {
      "calc_id": "cc_002",
      "label": "Loan Constant",
      "description": "Annual debt service as a percentage of loan amount. Useful benchmark for comparing to going-in cap rate — if loan constant exceeds cap rate, the deal is negatively leveraged.",
      "category": "debt_metrics",
      "inputs": [
        {
          "variable": "annual_ds",
          "label": "Annual Debt Service (amortizing)",
          "value": null,
          "source_ref": "debt_structure.amortizing_sizing_annual_debt_service",
          "is_live_ref": true
        },
        {
          "variable": "loan_amount",
          "label": "Loan Amount",
          "value": null,
          "source_ref": "debt_structure.loan_amount",
          "is_live_ref": true
        }
      ],
      "formula_description": "Annual debt service divided by loan amount",
      "formula_expression": "annual_ds / loan_amount",
      "result": 0.071,
      "result_unit": "pct",
      "result_label": "Loan Constant",
      "result_interpretation": "Loan constant of 7.10% exceeds going-in cap rate of 5.51% — deal is negatively leveraged at amortizing debt service. This is why DSCR is only 1.11x. IO period uses the note rate and drops effective constant to 5.875%, still above cap rate.",
      "thresholds": {
        "target": null,
        "minimum": null,
        "maximum": null
      },
      "passes_threshold": null,
      "status": "computed",
      "error_message": null,
      "written_by": "user",
      "timestamp": "2026-04-24T14:12:00Z",
      "notes": "Negative leverage is the core structural risk of this deal. Year 2 NOI growth should close the gap."
    }
  ]
}
```

---

## Custom Scenarios {#custom_scenarios}

Scenario: what if the lender grants 24-month IO (instead of 12-month)? Also a sensitivity sweep on exit cap rate against levered IRR.

```json uw:section=custom_scenarios source=manual ts=2026-04-24T14:20:00Z v=1 confidence=high
{
  "_meta": {
    "section": "custom_scenarios",
    "provenance": {
      "source": "manual",
      "actor": "analyst",
      "agent_id": "user",
      "agent_version": null,
      "timestamp": "2026-04-24T14:20:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    }
  },
  "_notes": null,
  "scenarios": [
    {
      "scenario_id": "scen_001",
      "label": "24-Month IO",
      "description": "Lender grants 24-month interest-only period instead of 12-month. Year 2 cash flow improves significantly while NOI grows into debt service.",
      "rationale": "Current 12mo IO leaves DSCR at 1.145x in year 2 — tight. 24mo IO gives the management transition and rent-growth cycle time to run before full amortization kicks in.",
      "type": "upside",
      "based_on": "base_case",
      "overrides": [
        {
          "assumption_key": "io_period_months",
          "label": "IO Period (months)",
          "section_ref": "debt_structure",
          "field_ref": "io_period_months",
          "original_value": 12,
          "override_value": 24,
          "override_type": "absolute",
          "rationale": "Request 24mo IO from lender; available on their current multifamily sheet per loan officer"
        }
      ],
      "narrative_setup": "Assume lender approves 24-month IO at same rate (5.875%). IO monthly payment = $24,675 vs amortizing $29,813.50.",
      "results": {
        "noi": 396635,
        "egi": 630936,
        "dscr": null,
        "ltv": 0.7,
        "debt_yield": 0.0787,
        "irr": 0.0657,
        "equity_multiple": 1.35,
        "exit_value": null,
        "cash_on_cash_yr1": 0.0419,
        "passes_min_dscr": null,
        "min_dscr_threshold": 1,
        "additional_metrics": {
          "yr2_cash_flow_with_24mo_io": 113605,
          "yr2_coc_with_24mo_io": 0.0473,
          "yr2_dscr_io": 1.3837,
          "yr3_dscr_amortizing": 1.183
        }
      },
      "narrative_result": "With 24-month IO, year 2 cash flow rises from $51,942.96 to $113,605 and CoC improves from 2.16% to 4.73%. Year 2 IO DSCR is 1.3837x; year 3 amortizing DSCR is 1.18x. Only 36 amortizing payments occur before sale, leaving a $4,838,248.75 balance. The same year-6 NOI and 2% selling costs give levered IRR 6.57% and equity multiple 1.35x. Extra operating distributions are offset by slower principal repayment; returns do not improve over the base.",
      "status": "computed",
      "written_by": "user",
      "timestamp": "2026-04-24T14:20:00Z"
    }
  ],
  "sensitivity_sweeps": [
    {
      "sweep_id": "sweep_001",
      "label": "Levered IRR vs. Exit Cap Rate",
      "description": "Vary only exit cap. All EGI grows 3% annually and OpEx 2.5%; year-6 NOI sets the sale. Initial equity, base debt service and exit balance, and 2% selling costs stay fixed, as in the DCF sensitivity formula.",
      "variable_key": "exit_cap_rate",
      "variable_label": "Exit Cap Rate",
      "variable_values": [
        0.05,
        0.055,
        0.06,
        0.065,
        0.07
      ],
      "output_metric": "irr",
      "output_label": "Levered IRR",
      "results": [
        0.1538,
        0.1093,
        0.0657,
        0.0221,
        -0.0227
      ],
      "chart_type": "line",
      "status": "computed"
    }
  ]
}
```

---

## Lender Outreach {#x_lender_matrix}

Tracking lenders contacted, terms quoted, and next steps. Three lenders in conversation.

```json uw:section=x_lender_matrix source=manual ts=2026-04-24T10:00:00Z v=1 confidence=high
{
  "_meta": {
    "section": "x_lender_matrix",
    "provenance": {
      "source": "manual",
      "actor": "analyst",
      "agent_id": null,
      "agent_version": null,
      "timestamp": "2026-04-24T10:00:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    }
  },
  "_notes": null,
  "render_hint": {
    "include_in_output": false,
    "output_label": "Lender Outreach Log",
    "output_position": "appendix",
    "after_section_id": null,
    "visible_tiers": [
      "analyst"
    ]
  },
  "schema_version": null,
  "content": {
    "lenders": [
      {
        "name": "Javelina Commercial Bank",
        "contact": "Sarah M., CRE Lending",
        "status": "term_sheet_verbal",
        "loan_amount_quoted": 5040000,
        "rate_quoted": "5.875% fixed",
        "term_years": 5,
        "amortization": 30,
        "io_months_offered": 12,
        "ltv_max": 0.7,
        "recourse": "partial",
        "origination_fee": "1.0%",
        "notes": "Preferred lender. Verbally confirmed 12mo IO; exploring 24mo IO — answer expected by 4/28. Relationship lender, familiar with our other deals.",
        "next_step": "Follow up 4/28 re: 24mo IO availability",
        "last_contact": "2026-04-22"
      },
      {
        "name": "Desert Plains Bank",
        "contact": "Mike T., Commercial RE",
        "status": "indicative_terms_received",
        "loan_amount_quoted": 5040000,
        "rate_quoted": "6.125% fixed",
        "term_years": 5,
        "amortization": 30,
        "io_months_offered": 0,
        "ltv_max": 0.7,
        "recourse": "full",
        "origination_fee": "0.75%",
        "notes": "Higher rate, no IO, full recourse. Less competitive. Keep as backup.",
        "next_step": "Hold — only engage if Javelina Commercial falls through",
        "last_contact": "2026-04-20"
      },
      {
        "name": "Copperline Community Bank",
        "contact": "Direct outreach, no response yet",
        "status": "outreach_sent",
        "loan_amount_quoted": null,
        "rate_quoted": null,
        "term_years": null,
        "amortization": null,
        "io_months_offered": null,
        "ltv_max": null,
        "recourse": null,
        "origination_fee": null,
        "notes": "Smaller community bank, known for competitive multifamily terms in Phoenix. Sent package 4/23.",
        "next_step": "Follow up 4/28 if no response",
        "last_contact": "2026-04-23"
      }
    ]
  }
}
```

---


```json uw:section=risk_assessment source=agent/risk-rater ts=2026-04-25T17:56:42.213Z v=2 confidence=medium
{
  "_meta": {
    "section": "risk_assessment",
    "provenance": {
      "source": "agent/risk-rater",
      "actor": "system",
      "agent_id": "risk-rater",
      "agent_version": "1.0.0",
      "timestamp": "2026-04-25T17:56:42.212Z",
      "notes": null
    },
    "quality": {
      "confidence": "medium",
      "human_review_required": true,
      "flags": [
        "dscr_warning_amortizing",
        "loss_to_lease_present",
        "dscr_below_threshold",
        "t12_not_cpa_prepared",
        "stress_return_models_pending",
        "borrower_sponsor_support_unverified",
        "expense_understatement_risk",
        "phoenix_supply_pipeline_elevated",
        "irr_below_hurdle_risk"
      ],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 2,
      "superseded": false
    }
  },
  "_notes": null,
  "overall_rating": "WATCH",
  "risk_score": 63.15,
  "risk_score_scale": "0–100 (higher = riskier)",
  "recommendation": "conditional_proceed",
  "recommendation_summary": "Parkview Apartments presents a credible income-stabilization thesis in a supply-constrained infill submarket, but the deal carries a cluster of moderate risks that collectively warrant a WATCH rating and conditional approval. DSCR at 1.109x (amortizing) is below this example's 1.25x coverage limit, levered IRR of 6.57% is thin relative to typical multifamily return hurdles, and the T-12 financials are unaudited. Proceed subject to conditions listed below.",
  "dimension_scores": {
    "credit_structure": {
      "score": 58,
      "weight": 0.25,
      "notes": "DSCR of 1.109x (amortizing) is below this example's 1.25x coverage limit and the 1.20x validation warning band. IO period of 12 months provides near-term cash flow cushion (Yr1 NCF(L) = $100,535) but amortizing debt service compresses coverage materially in Yr2 (NCF(L) drops to $51,943). Loan constant of 7.1% against a going-in cap of 5.51% creates negative leverage — equity returns depend entirely on NOI growth and exit valuation at the higher 6.0% cap rate. LTV of 70% is at this example's limit. Partial recourse is noted; stated sponsor net worth is $8.4 million and liquidity $480,000, subject to independent confirmation."
    },
    "asset_quality": {
      "score": 55,
      "weight": 0.2,
      "notes": "1987 vintage garden-style, Class B, average-to-good condition. Common areas recently updated by seller. No deferred maintenance flagged in preliminary walk, but formal PCA has not been confirmed. 48-unit scale limits operational efficiency. Amenity set (pool, laundry, covered parking) is adequate for workforce renter profile. No unit-level renovation required per thesis — this is a key assumption that must be validated in DD."
    },
    "income_stability": {
      "score": 60,
      "weight": 0.2,
      "notes": "4.21% loss-to-lease is a double-edged signal: it confirms upside potential but also indicates stale leases and renewal execution risk. Natural turnover of 25–30%/yr supports the 18-month lease-up timeline, but this is a projection, not a contractual certainty. T-12 prepared by the management company (not a CPA) — expenses may be understated, which would overstate in-place NOI. Management fee reduction from 10% to 5.5% is the single largest NOI lever (~$29k) and is achievable but operationally dependent on successful PM transition."
    },
    "market_conditions": {
      "score": 60,
      "weight": 0.15,
      "notes": "Glendale/West Phoenix submarket vacancy is below metro average (<5%), and rent growth is positive at ~3%/yr. Cap rates for B-class multifamily have stabilized at 5.25–5.75%. However, Phoenix metro supply pipeline is elevated for 2026–2027, concentrated in Scottsdale/Tempe — limited direct competition at this price point, but broader metro absorption pressure could slow rent growth in Yr2. Exit cap assumption of 6.00% is conservative relative to current market (5.25–5.75%), which provides some downside protection on exit valuation."
    },
    "sponsor_execution": {
      "score": 65,
      "weight": 0.15,
      "notes": "Sponsor financials state $8.4 million net worth and $480,000 liquidity. Independent support for those statements remains a data gap — partial recourse structure means sponsor creditworthiness is a direct credit consideration. Execution risk on PM replacement is moderate: month-to-month management contract simplifies transition, but operational continuity during changeover must be managed. Thesis requires no capital outlay, which reduces execution complexity but also means NOI growth is entirely dependent on leasing velocity."
    },
    "return_profile": {
      "score": 68,
      "weight": 0.05,
      "notes": "Levered IRR of 6.57% is below typical multifamily return hurdles (7–9% for value-add/stabilization plays). Base equity multiple is stated at 1.35x. The 24-month IO scenario has a complete cash-flow model; the separate rent-capture narrative has no complete return model. True all-in yield of 5.33% is below the loan constant of 7.1%, confirming negative leverage at entry. Returns are back-loaded and sensitive to exit cap rate."
    },
    "data_quality": {
      "score": 70,
      "weight": 0.05,
      "notes": "The record contains both coverage figures, LTV, NOI detail, base equity multiple, sponsor financials and four numerical stress rows. The stress rows cover operating shocks, not complete terminal-inclusive scenario returns. Independent source confirmation remains required."
    }
  },
  "weighted_risk_score_components": {
    "credit_structure": {
      "raw": 58,
      "weighted": 14.5
    },
    "asset_quality": {
      "raw": 55,
      "weighted": 11
    },
    "income_stability": {
      "raw": 60,
      "weighted": 12
    },
    "market_conditions": {
      "raw": 60,
      "weighted": 9
    },
    "sponsor_execution": {
      "raw": 65,
      "weighted": 9.75
    },
    "return_profile": {
      "raw": 68,
      "weighted": 3.4
    },
    "data_quality": {
      "raw": 70,
      "weighted": 3.5
    }
  },
  "key_risks": [
    {
      "id": "KR-01",
      "category": "debt_structure",
      "severity": "high",
      "description": "DSCR (amortizing) of 1.109x is below this example's 1.25x coverage limit. Yr2 levered NCF drops to $51,943 — a 48% decline from Yr1 — as IO period expires. Any NOI shortfall in Yr2 (expense creep, slower lease-up, vacancy spike) could push DSCR below 1.0x.",
      "mitigant": "IO period provides 12-month buffer. NOI growth trajectory ($396k → $409k in Yr2) partially offsets amortization drag. Management fee savings are immediate and high-confidence."
    },
    {
      "id": "KR-02",
      "category": "income",
      "severity": "high",
      "description": "T-12 financials prepared by the incumbent management company, not a CPA. Expenses may be understated, which would overstate in-place NOI and the going-in cap rate. This is a foundational underwriting input that has not been independently verified.",
      "mitigant": "Require CPA-reviewed or audited T-12 as a DD condition. Cross-check expense ratios against market benchmarks for comparable 48-unit assets in the submarket."
    },
    {
      "id": "KR-03",
      "category": "sponsor",
      "severity": "high",
      "description": "Sponsor net worth of $8.4 million and liquidity of $480,000 are stated. With partial recourse, independently confirm those figures and credit quality before assessing guarantor strength.",
      "mitigant": "Obtain full sponsor financial package (personal financial statement, credit report, schedule of real estate owned, prior deal track record) before credit approval."
    },
    {
      "id": "KR-04",
      "category": "income",
      "severity": "medium",
      "description": "4.21% loss-to-lease creates renewal execution risk. Leases are stale; tenants paying below-market rents may resist renewal at higher rates, leading to elevated turnover costs or vacancy during lease-up.",
      "mitigant": "25–30%/yr natural turnover supports gradual lease-up without forced buyouts. Submarket vacancy <5% provides absorption cushion. Underwrite conservative lease-up timeline of 18–24 months."
    },
    {
      "id": "KR-05",
      "category": "market",
      "severity": "medium",
      "description": "Phoenix metro supply pipeline is elevated for 2026–2027. While new supply is concentrated in Scottsdale/Tempe, broader metro absorption pressure could slow rent growth in Yr2, which is the most critical year for the lease-up thesis.",
      "mitigant": "Submarket-specific vacancy <5% and workforce renter profile limit direct competition from Class A new supply. Exit cap of 6.00% is conservative relative to current market."
    },
    {
      "id": "KR-06",
      "category": "returns",
      "severity": "medium",
      "description": "Levered IRR of 6.57% is thin for a value-add/stabilization play. Negative leverage at entry (true all-in yield 5.33% vs. loan constant 7.1%) means equity returns are entirely dependent on NOI growth and exit multiple. Limited margin for error.",
      "mitigant": "Rent-capture upside requires a complete scenario model before quoting returns. Long-term hold strategy reduces exit timing risk. Conservative exit cap (6.00%) provides valuation buffer."
    },
    {
      "id": "KR-07",
      "category": "data",
      "severity": "medium",
      "description": "All four stress scenarios contain numerical operating results and pass/fail decisions. Complete scenario IRRs are not provided; operating coverage alone does not establish investment returns.",
      "mitigant": "Review the populated operating stress rows and supply complete scenario return models before final credit approval. Flag for compliance and assembly resolution."
    },
    {
      "id": "KR-08",
      "category": "operations",
      "severity": "low",
      "description": "PM transition from incumbent (month-to-month) to new operator carries short-term operational risk: tenant communication, rent collection continuity, maintenance response during changeover.",
      "mitigant": "Month-to-month contract simplifies termination. New PM should be identified and onboarded pre-close or within 30 days of closing. Transition plan should be a closing deliverable."
    }
  ],
  "stress_test_summary": {
    "status": "computed_operating_stress",
    "note": "All four stress rows contain numerical DSCR and debt-yield results. Review them before approval; complete stressed return streams remain unavailable.",
    "qualitative_assessment": "Given DSCR of 1.109x at base case, a 9.80% decline from base NOI reaches 1.0x amortizing coverage; the threshold from projected year-2 NOI is a 12.68% decline. The deal has limited cushion for simultaneous adverse events (e.g., vacancy spike + expense creep + slower rent growth). The IO period provides a 12-month buffer, but the Yr2 cliff is a structural vulnerability."
  },
  "conditions_for_approval": [
    "COND-01: Obtain CPA-reviewed or audited T-12 financials. Reconcile against management-prepared T-12. Any expense restatement must be re-run through NOI model.",
    "COND-02: Full sponsor/borrower financial package required: personal financial statement, credit report, schedule of real estate owned, prior multifamily deal track record.",
    "COND-03: Review the four numerical stress rows and supply complete scenario return models before final credit committee submission.",
    "COND-04: Third-party Property Condition Assessment (PCA) required. Confirm no deferred maintenance or capital needs beyond preliminary walk findings.",
    "COND-05: Identify and confirm replacement property management firm pre-close. PM transition plan to be a closing deliverable.",
    "COND-06: Confirm the stated 1.35x base equity multiple and the populated sources & uses against independent support.",
    "COND-07: Appraisal required. Confirm UW value and going-in cap rate against independent third-party opinion.",
    "COND-08: Reduce the loan to $4,400,000 or less, or obtain a signed exception for 1.109x coverage and 7.87% debt yield.",
    "COND-09: Investment committee accepts a return below 7% in writing, or the price falls to about $7,130,000."
  ],
  "upside_scenario": {
    "irr": null,
    "equity_multiple": null,
    "dscr": null,
    "description": "Full execution of rent-growth thesis (loss-to-lease captured within 18 months), management fee reduction realized immediately, submarket vacancy holds below 5%, exit at 5.75% cap rate."
  },
  "downside_scenario": {
    "irr": null,
    "equity_multiple": null,
    "dscr": null,
    "description": "Qualitative return narrative only; numerical operating stress results are present. Key downside drivers: T-12 expense restatement reduces in-place NOI by 5–10%; lease-up takes 24–30 months vs. 18 months; Phoenix metro supply pressure holds rent growth to 1–2% in Yr2; exit cap widens to 6.25–6.50%. This narrative has no complete cash-flow model, so no scenario IRR or protection from equity loss is established."
  },
  "comparable_deal_benchmarks": {
    "dscr_policy_threshold": 1.25,
    "dscr_actual": 1.109,
    "dscr_variance": -0.141,
    "ltv_policy_max": 0.7,
    "ltv_actual": 0.7,
    "ltv_variance": 0,
    "irr_typical_hurdle_low": 0.07,
    "irr_typical_hurdle_high": 0.09,
    "irr_actual": 0.0657,
    "irr_variance_vs_hurdle_low": -0.0043,
    "debt_yield_actual": 0.0787,
    "debt_yield_benchmark_min": 0.09,
    "debt_yield_status": "fail"
  },
  "pipeline_gate_status": {
    "l6_risk": "complete",
    "blocking_flags": [],
    "conditions_outstanding": 9,
    "ready_for_l7_assembly": false,
    "review_gate_note": "Assembly should not proceed until COND-01 through COND-09 are resolved, the populated stress rows are reviewed, and stated sponsor data has independent support. Deal is conditionally approvable — not unconditionally approvable at this stage."
  }
}
```

## Pipeline Log {#pipeline_log}

```json uw:section=pipeline_log source=system/unspecified ts=2026-04-25T17:56:42.213Z v=2
{
  "_meta": {
    "section": "pipeline_log",
    "provenance": {
      "source": "system/unspecified",
      "actor": "system",
      "agent_id": "system",
      "agent_version": "1.1.0",
      "timestamp": "2026-04-25T17:56:42.213Z",
      "notes": null
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 2,
      "superseded": false
    }
  },
  "entries": [
    {
      "entry_id": "e001",
      "timestamp": "2026-04-24T09:00:00Z",
      "event_type": "file_created",
      "agent_or_actor": "uwmd:init",
      "section_affected": null,
      "status": "success",
      "input_sections": [],
      "output_sections": [
        "frontmatter"
      ],
      "flags_raised": [],
      "flags_cleared": [],
      "duration_ms": 12,
      "input_hash": null,
      "output_hash": null,
      "error_code": null,
      "error_message": null,
      "notes": "File initialized via uwmd init --scenario stabilized_acquisition --address '1234 W Palisade Wash Rd, Glendale AZ 85301'"
    },
    {
      "entry_id": "e002",
      "timestamp": "2026-04-24T09:05:00Z",
      "event_type": "wizard_input",
      "agent_or_actor": "wizard:step_1",
      "section_affected": "property",
      "status": "success",
      "input_sections": [],
      "output_sections": [
        "property"
      ],
      "flags_raised": [],
      "flags_cleared": [],
      "duration_ms": null,
      "input_hash": null,
      "output_hash": null,
      "error_code": null,
      "error_message": null,
      "notes": "Property details entered via wizard step 1"
    },
    {
      "entry_id": "e003",
      "timestamp": "2026-04-24T09:15:00Z",
      "event_type": "user_edit",
      "agent_or_actor": "user:analyst",
      "section_affected": "deal_context",
      "status": "success",
      "input_sections": [],
      "output_sections": [
        "deal_context"
      ],
      "flags_raised": [],
      "flags_cleared": [],
      "duration_ms": null,
      "input_hash": null,
      "output_hash": null,
      "error_code": null,
      "error_message": null,
      "notes": "Deal narrative and investment thesis written"
    },
    {
      "entry_id": "e004",
      "timestamp": "2026-04-24T10:12:00Z",
      "event_type": "agent_run",
      "agent_or_actor": "agent:rent-roll-extractor",
      "section_affected": "rent_roll",
      "status": "success",
      "input_sections": [],
      "output_sections": [
        "rent_roll"
      ],
      "flags_raised": [
        "7_units_month_to_month"
      ],
      "flags_cleared": [],
      "duration_ms": 3420,
      "input_hash": "sha256:e3b0c44298fc",
      "output_hash": "sha256:1a2b3c4d5e6f",
      "error_code": null,
      "error_message": null,
      "notes": "Parsed parkview_rent_roll_apr2026.xlsx — 48 records, 0 errors"
    },
    {
      "entry_id": "e005",
      "timestamp": "2026-04-24T10:18:00Z",
      "event_type": "agent_run",
      "agent_or_actor": "agent:statement-extractor",
      "section_affected": "operating_statement",
      "status": "success",
      "input_sections": [],
      "output_sections": [
        "operating_statement"
      ],
      "flags_raised": [
        "management_fee_above_market",
        "utilities_potentially_understated",
        "not_cpa_certified"
      ],
      "flags_cleared": [],
      "duration_ms": 4810,
      "input_hash": "sha256:a1b2c3d4e5f6",
      "output_hash": "sha256:2b3c4d5e6f7a",
      "error_code": null,
      "error_message": null,
      "notes": "Parsed parkview_t12_2025.pdf — T-12 through Dec 2025"
    },
    {
      "entry_id": "e006",
      "timestamp": "2026-04-24T11:05:00Z",
      "event_type": "engine_run",
      "agent_or_actor": "engine:calculations",
      "section_affected": "noi_model",
      "status": "success",
      "input_sections": [
        "rent_roll",
        "operating_statement"
      ],
      "output_sections": [
        "noi_model"
      ],
      "flags_raised": [],
      "flags_cleared": [],
      "duration_ms": 88,
      "input_hash": "sha256:f7e8d9c0b1a2",
      "output_hash": "sha256:3c4d5e6f7a8b",
      "error_code": null,
      "error_message": null,
      "notes": null
    },
    {
      "entry_id": "e007",
      "timestamp": "2026-04-24T11:10:00Z",
      "event_type": "engine_run",
      "agent_or_actor": "engine:dcf",
      "section_affected": "dcf",
      "status": "success",
      "input_sections": [
        "noi_model",
        "debt_structure"
      ],
      "output_sections": [
        "dcf",
        "stress_tests"
      ],
      "flags_raised": [
        "moderate_stress_fails_dscr"
      ],
      "flags_cleared": [],
      "duration_ms": 124,
      "input_hash": "sha256:f7e8d9c0b1a2",
      "output_hash": "sha256:4d5e6f7a8b9c",
      "error_code": null,
      "error_message": null,
      "notes": null
    },
    {
      "entry_id": "e008",
      "timestamp": "2026-04-24T11:16:00Z",
      "event_type": "validation",
      "agent_or_actor": "engine:validation",
      "section_affected": "validation",
      "status": "success",
      "input_sections": [
        "noi_model",
        "debt_structure",
        "dcf",
        "valuation"
      ],
      "output_sections": [
        "validation"
      ],
      "flags_raised": [
        "dscr_warning_amortizing"
      ],
      "flags_cleared": [],
      "duration_ms": 42,
      "input_hash": "sha256:f7e8d9c0b1a2",
      "output_hash": null,
      "error_code": null,
      "error_message": null,
      "notes": "2 financial validity flags, 4 completeness flags, 0 blocking flags on financial metrics"
    },
    {
      "entry_id": "e009",
      "timestamp": "2026-04-24T12:30:00Z",
      "event_type": "agent_run",
      "agent_or_actor": "agent:market-analyst",
      "section_affected": "market_analysis",
      "status": "success",
      "input_sections": [
        "property"
      ],
      "output_sections": [
        "market_analysis"
      ],
      "flags_raised": [],
      "flags_cleared": [],
      "duration_ms": 8920,
      "input_hash": null,
      "output_hash": null,
      "error_code": null,
      "error_message": null,
      "notes": "Market data via web search — Mesquite Market Data not connected"
    },
    {
      "entry_id": "e010",
      "timestamp": "2026-04-24T14:10:00Z",
      "event_type": "user_edit",
      "agent_or_actor": "user:analyst",
      "section_affected": "custom_calculations",
      "status": "success",
      "input_sections": [
        "noi_model",
        "valuation",
        "sources_uses",
        "debt_structure"
      ],
      "output_sections": [
        "custom_calculations"
      ],
      "flags_raised": [],
      "flags_cleared": [],
      "duration_ms": null,
      "input_hash": null,
      "output_hash": null,
      "error_code": null,
      "error_message": null,
      "notes": "Added true all-in yield and loan constant calculations"
    },
    {
      "entry_id": "e011",
      "timestamp": "2026-04-24T14:20:00Z",
      "event_type": "user_edit",
      "agent_or_actor": "user:analyst",
      "section_affected": "custom_scenarios",
      "status": "success",
      "input_sections": [
        "debt_structure",
        "dcf"
      ],
      "output_sections": [
        "custom_scenarios"
      ],
      "flags_raised": [],
      "flags_cleared": [],
      "duration_ms": null,
      "input_hash": null,
      "output_hash": null,
      "error_code": null,
      "error_message": null,
      "notes": "Added 24mo IO scenario and exit cap rate sensitivity sweep"
    },
    {
      "entry_id": "log_1777139802215_rita",
      "timestamp": "2026-04-25T17:56:42.213Z",
      "event_type": "agent_run",
      "agent_or_actor": "risk-rater",
      "section_affected": "risk_assessment",
      "status": "success",
      "input_sections": [
        "deal_context",
        "property",
        "noi_model",
        "valuation",
        "debt_structure",
        "market_analysis",
        "borrower_sponsor",
        "stress_tests",
        "dcf",
        "compliance"
      ],
      "output_sections": [
        "risk_assessment"
      ],
      "flags_raised": [
        "dscr_warning_amortizing",
        "loss_to_lease_present",
        "dscr_below_threshold",
        "t12_not_cpa_prepared",
        "stress_return_models_pending",
        "borrower_sponsor_support_unverified",
        "expense_understatement_risk",
        "phoenix_supply_pipeline_elevated",
        "irr_below_hurdle_risk"
      ],
      "flags_cleared": [],
      "duration_ms": 78078,
      "input_hash": null,
      "output_hash": null,
      "error_code": null,
      "error_message": null,
      "notes": null
    }
  ]
}
```

---

*uw_2026_a3f9b1 | Parkview Apartments — Glendale, AZ | v1.1 format | Generated 2026-04-24*  
*Pipeline status: ingestion through structuring complete, compliance in progress, risk rating and assembly pending. Not ready for credit submission.*

## Preliminary Sizing

Sizing against this example's limits: 70% loan to value, 1.25x coverage on the amortizing payment and a 9% debt yield. The proposed $5,040,000 loan meets the loan-to-value limit exactly and exceeds the coverage and debt-yield sizings. Debt yield governs at $4,407,056, so the loan is $632,944 over and is carried as an exception. The lender accepted the structure on the strength of the loss-to-lease story and the 12-month IO period.

```json uw:section=preliminary_sizing source=manual ts=2026-08-26T09:00:00Z v=1 confidence=medium
{
  "_meta": {
    "section": "preliminary_sizing",
    "provenance": {
      "source": "manual",
      "actor": "analyst",
      "agent_id": null,
      "agent_version": null,
      "timestamp": "2026-08-26T09:00:00Z",
      "notes": "Proposed loan meets the 70% LTV limit exactly but exceeds the 1.25x DSCR and 9% debt-yield sizings. It is an exception to this example's limits."
    },
    "quality": {
      "confidence": "medium",
      "human_review_required": false,
      "flags": [
        "proposed_loan_exceeds_conservative_sizing"
      ],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    }
  },
  "sizing_basis": {
    "noi_underwritten": 396635,
    "value_basis": 7200000,
    "annual_debt_constant": 0.071
  },
  "constraints": [
    {
      "test": "max_ltv",
      "limit": 0.70,
      "max_loan": 5040000
    },
    {
      "test": "min_dscr",
      "limit": 1.25,
      "max_loan": 4470101
    },
    {
      "test": "min_debt_yield",
      "limit": 0.09,
      "max_loan": 4407056
    }
  ],
  "max_supportable_loan": 4407056,
  "governing_constraint": "debt_yield",
  "proposed_loan": 5040000,
  "proposed_within_constraints": false,
  "shortfall": 632944
}
```
