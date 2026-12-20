---
uw_version: "3.0"
deal_id: RFC0094-35
deal_name: "RFC0094 synthetic 35-meta-leaf-values"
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
created_by: "analyst"
---

# RFC0094 synthetic 35-meta-leaf-values

The initial property block is a positive screening control. The appended
blocks deliberately violate only the diagnostic conditions stated below.

```json uw:section=property source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium
{
  "_meta": {
    "section": "property",
    "provenance": {
      "source": "manual",
      "actor": "analyst",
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

# Authored diagnostic controls

```json uw:section=x_leaf_invalid_0
{"_meta":{"section":"x_leaf_invalid_0","provenance":{"source":"manual","actor":"analyst","timestamp":"2026-10-18T00:00:00+00:00"},"quality":{"confidence":"verified","human_review_required":false},"lifecycle":{"revision":0,"superseded":false}},"value":1}
```

```json uw:section=x_leaf_invalid_1
{"_meta":{"section":"x_leaf_invalid_1","provenance":{"source":"manual","actor":"analyst","timestamp":null},"quality":{"confidence":null,"human_review_required":false},"lifecycle":{"revision":null,"superseded":false}},"value":1}
```

```json uw:section=x_leaf_invalid_2
{"_meta":{"section":"x_leaf_invalid_2","provenance":{"source":"manual","actor":"analyst","timestamp":[]},"quality":{"confidence":{},"human_review_required":false},"lifecycle":{"revision":true,"superseded":false}},"value":1}
```

```json uw:section=x_leaf_invalid_3
{"_meta":{"section":"x_leaf_invalid_3","provenance":{"source":"manual","actor":"analyst","timestamp":false},"quality":{"confidence":" high ","human_review_required":false},"lifecycle":{"revision":1.5,"superseded":false}},"value":1}
```

```json uw:section=x_leaf_valid_0
{"_meta":{"section":"x_leaf_valid_0","provenance":{"source":"manual","actor":"analyst","timestamp":"0000-02-29T23:59:59.000000001Z"},"quality":{"confidence":"high","human_review_required":false},"lifecycle":{"revision":1e+20,"superseded":false}},"value":1}
```

```json uw:section=x_leaf_valid_1
{"_meta":{"section":"x_leaf_valid_1","provenance":{"source":"manual","actor":"analyst","timestamp":"0000-02-29T23:59:59.000000001Z"},"quality":{"confidence":"medium","human_review_required":false},"lifecycle":{"revision":1e+20,"superseded":false}},"value":1}
```

```json uw:section=x_leaf_valid_2
{"_meta":{"section":"x_leaf_valid_2","provenance":{"source":"manual","actor":"analyst","timestamp":"0000-02-29T23:59:59.000000001Z"},"quality":{"confidence":"low","human_review_required":false},"lifecycle":{"revision":1e+20,"superseded":false}},"value":1}
```

```json uw:section=x_leaf_absent
{"_meta":{"section":"x_leaf_absent","provenance":{"source":"manual","actor":"analyst"},"quality":{"human_review_required":false},"lifecycle":{"superseded":false}},"value":1}
```

