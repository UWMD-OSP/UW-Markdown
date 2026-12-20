---
uw_version: "3.0"
deal_id: "cc-noi-05-negative-other-side-boundary"
deal_name: "NOI restatement control"
asset_class: office
currency_code: USD
conventions:
  reserves_placement: below-noi
deal_stage: screening
status: in_progress
---

# RFC 0119 NOI restatement control

```json uw:section=property source=manual ts=2026-10-22T00:00:00Z v=1 confidence=high
{
  "_meta": {
    "section": "property",
    "provenance": {
      "source": "manual",
      "actor": "conformance",
      "agent_id": null,
      "agent_version": null,
      "timestamp": "2026-10-22T00:00:00Z",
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
  "address": "1 Fictional Example Way",
  "asset_class": "office",
  "rentable_square_feet": 10000
}
```

```json uw:section=noi_model source=manual ts=2026-10-22T00:00:00Z v=1 confidence=high
{
  "_meta": {
    "section": "noi_model",
    "provenance": {
      "source": "manual",
      "actor": "conformance",
      "agent_id": null,
      "agent_version": null,
      "timestamp": "2026-10-22T00:00:00Z",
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
  "coverage_period": {"start": "2028-01-01", "end_exclusive": "2029-01-01", "point_in_time": "closing"},
  "income": {"effective_gross_income": 0},
  "expenses": {"real_estate_taxes": {"value": 0}, "insurance": {"value": 272000}, "management_fees": {"value": 0}, "payroll_benefits": {"value": 0}, "utilities": {"value": 0}, "repairs_maintenance": {"value": 0}, "contract_services": {"value": 0}, "marketing_advertising": {"value": 0}, "administrative": {"value": 0}, "professional_fees": {"value": 0}, "recurring_capital_expenditures": {"value": 0}, "replacement_reserves": {"value": 0}, "ti_lc": {"value": 0}, "operating_ex_reserves": 272000},
  "net_operating_income": -272000
}
```

```json uw:section=debt_structure source=manual ts=2026-10-22T00:00:00Z v=1 confidence=high
{
  "_meta": {
    "section": "debt_structure",
    "provenance": {
      "source": "manual",
      "actor": "conformance",
      "agent_id": null,
      "agent_version": null,
      "timestamp": "2026-10-22T00:00:00Z",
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
  "coverage_period": {"start": "2028-01-01", "end_exclusive": "2029-01-01", "point_in_time": "closing"},
  "underwritten_noi": -271500
}
```

```json uw:section=dcf source=manual ts=2026-10-22T00:00:00Z v=1 confidence=high
{
  "_meta": {
    "section": "dcf",
    "provenance": {
      "source": "manual",
      "actor": "conformance",
      "agent_id": null,
      "agent_version": null,
      "timestamp": "2026-10-22T00:00:00Z",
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
  "annual_cash_flows": [
    {
      "year": 1,
      "noi": -271500
    }
  ]
}
```
