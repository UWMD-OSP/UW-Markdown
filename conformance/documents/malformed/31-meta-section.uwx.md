---
uw_version: "3.0"
deal_id: RFC0093-31
deal_name: "RFC0093 synthetic 31-meta-section"
created: "2026-01-15T10:00:00Z"
last_modified: "2026-01-15T10:00:00Z"
property_address: "100 Test Lane"
city: "Phoenix"
state: "AZ"
zip: "85001"
asset_class: multifamily
deal_stage: screening
status: in_progress
recommendation: pending
quick_metrics:
  purchase_price: 10000000
  loan_amount: 7500000
  noi_underwritten: 600000
  dscr_noi: 1.25
  dscr_noi_dscr_debt_service: actual
  ltv: 0.75
  debt_yield_noi: 0.08
  debt_yield_noi_balance: loan-at-close
  cap_rate: 0.06
  equity_required: 2500000
flags: []
blocking_flags: []
tier: screener
created_by: "rfc0093-synthetic-author"
---

# RFC0093 synthetic 31-meta-section

The initial property block is a positive screening control. The appended
blocks deliberately violate only the diagnostic conditions stated below.

```json uw:section=property source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium
{
  "_meta": {
    "section": "property",
    "provenance": {
      "source": "manual",
      "actor": "rfc0093-synthetic-author",
      "agent_id": null,
      "agent_version": null,
      "timestamp": "2026-01-15T10:00:00Z",
      "notes": null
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
  "total_units": 50,
  "year_built": 1995,
  "building_class": "B",
  "asset_subtype": "garden",
  "total_nra_sqft": 45000,
  "land_area_acres": 2.1,
  "stories": 2,
  "parking_spaces": 75,
  "parking_type": "surface",
  "zoning": "R-3",
  "condition": "good",
  "amenities": [
    "pool",
    "laundry"
  ]
}
```

# Explicit diagnostic controls

```json uw:section=x_meta_section
{"_meta": {"section": null, "provenance": {"source": "manual", "actor": "rfc0093-synthetic-author", "timestamp": "2026-10-18T00:00:00Z"}, "quality": {"confidence": "high", "human_review_required": false}, "lifecycle": {"revision": 1, "superseded": false}}}
```

```json uw:section=x_meta_section
{"_meta": {"section": "", "provenance": {"source": "manual", "actor": "rfc0093-synthetic-author", "timestamp": "2026-10-18T00:00:00Z"}, "quality": {"confidence": "high", "human_review_required": false}, "lifecycle": {"revision": 1, "superseded": false}}}
```

```json uw:section=x_meta_section
{"_meta": {"section": false, "provenance": {"source": "manual", "actor": "rfc0093-synthetic-author", "timestamp": "2026-10-18T00:00:00Z"}, "quality": {"confidence": "high", "human_review_required": false}, "lifecycle": {"revision": 1, "superseded": false}}}
```

```json uw:section=x_meta_section
{"_meta": {"section": 0, "provenance": {"source": "manual", "actor": "rfc0093-synthetic-author", "timestamp": "2026-10-18T00:00:00Z"}, "quality": {"confidence": "high", "human_review_required": false}, "lifecycle": {"revision": 1, "superseded": false}}}
```

```json uw:section=x_meta_section
{"_meta": {"section": [], "provenance": {"source": "manual", "actor": "rfc0093-synthetic-author", "timestamp": "2026-10-18T00:00:00Z"}, "quality": {"confidence": "high", "human_review_required": false}, "lifecycle": {"revision": 1, "superseded": false}}}
```

```json uw:section=x_meta_section
{"_meta": {"section": {}, "provenance": {"source": "manual", "actor": "rfc0093-synthetic-author", "timestamp": "2026-10-18T00:00:00Z"}, "quality": {"confidence": "high", "human_review_required": false}, "lifecycle": {"revision": 1, "superseded": false}}}
```

```json uw:section=x_meta_section
{"_meta": {"section": "different", "provenance": {"source": "manual", "actor": "rfc0093-synthetic-author", "timestamp": "2026-10-18T00:00:00Z"}, "quality": {"confidence": "high", "human_review_required": false}, "lifecycle": {"revision": 1, "superseded": false}}}
```

```json uw:section=x_meta_section
{"_meta": {"section": "x_meta_section", "provenance": {"source": "manual", "actor": "rfc0093-synthetic-author", "timestamp": "2026-10-18T00:00:00Z"}, "quality": {"confidence": "high", "human_review_required": false}, "lifecycle": {"revision": 1, "superseded": false}}}
```
