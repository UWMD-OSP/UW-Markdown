---
uw_version: "3.0"
deal_id: 43-meta-reference-calendar
deal_name: "RFC0095 authored admission control"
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

# RFC0095 authored admission control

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

# Independently authored RFC0095 predicates

```json uw:section=x_calendar_0
{"_meta":{"section":"x_calendar_0","provenance":{"source":"manual","actor":"synthetic reviewer","timestamp":"2026-10-18T00:00:00Z","market_data_ref":{"document_id":"","digest":"sha256:0000000000000000000000000000000000000000000000000000000000000000","as_of":"0001-01-01"}},"quality":{"confidence":"high","human_review_required":false},"lifecycle":{"revision":1,"superseded":false}},"value":1}
```

```json uw:section=x_calendar_1
{"_meta":{"section":"x_calendar_1","provenance":{"source":"manual","actor":"synthetic reviewer","timestamp":"2026-10-18T00:00:00Z","market_data_ref":{"document_id":"","digest":"sha256:0000000000000000000000000000000000000000000000000000000000000000","as_of":"9999-12-31"}},"quality":{"confidence":"high","human_review_required":false},"lifecycle":{"revision":1,"superseded":false}},"value":1}
```

```json uw:section=x_calendar_2
{"_meta":{"section":"x_calendar_2","provenance":{"source":"manual","actor":"synthetic reviewer","timestamp":"2026-10-18T00:00:00Z","market_data_ref":{"document_id":"","digest":"sha256:0000000000000000000000000000000000000000000000000000000000000000","as_of":"1900-02-29"}},"quality":{"confidence":"high","human_review_required":false},"lifecycle":{"revision":1,"superseded":false}},"value":1}
```

```json uw:section=x_calendar_3
{"_meta":{"section":"x_calendar_3","provenance":{"source":"manual","actor":"synthetic reviewer","timestamp":"2026-10-18T00:00:00Z","market_data_ref":{"document_id":"","digest":"sha256:0000000000000000000000000000000000000000000000000000000000000000","as_of":"2000-02-29"}},"quality":{"confidence":"high","human_review_required":false},"lifecycle":{"revision":1,"superseded":false}},"value":1}
```

```json uw:section=x_calendar_4
{"_meta":{"section":"x_calendar_4","provenance":{"source":"manual","actor":"synthetic reviewer","timestamp":"2026-10-18T00:00:00Z","market_data_ref":{"document_id":"","digest":"sha256:0000000000000000000000000000000000000000000000000000000000000000","as_of":"2026-02-29"}},"quality":{"confidence":"high","human_review_required":false},"lifecycle":{"revision":1,"superseded":false}},"value":1}
```

```json uw:section=x_calendar_5
{"_meta":{"section":"x_calendar_5","provenance":{"source":"manual","actor":"synthetic reviewer","timestamp":"2026-10-18T00:00:00Z","market_data_ref":{"document_id":"","digest":"sha256:0000000000000000000000000000000000000000000000000000000000000000","as_of":"2026-06-30\n"}},"quality":{"confidence":"high","human_review_required":false},"lifecycle":{"revision":1,"superseded":false}},"value":1}
```

```json uw:section=x_calendar_6
{"_meta":{"section":"x_calendar_6","provenance":{"source":"manual","actor":"synthetic reviewer","timestamp":"2026-10-18T00:00:00Z","market_data_ref":{"document_id":"","digest":"sha256:0000000000000000000000000000000000000000000000000000000000000000","as_of":"２０２６-06-30"}},"quality":{"confidence":"high","human_review_required":false},"lifecycle":{"revision":1,"superseded":false}},"value":1}
```

```json uw:section=x_calendar_7
{"_meta":{"section":"x_calendar_7","provenance":{"source":"manual","actor":"synthetic reviewer","timestamp":"2026-10-18T00:00:00Z","market_data_ref":{"document_id":"","digest":"sha256:0000000000000000000000000000000000000000000000000000000000000000","as_of":"0000-01-01"}},"quality":{"confidence":"high","human_review_required":false},"lifecycle":{"revision":1,"superseded":false}},"value":1}
```

```json uw:section=x_calendar_8
{"_meta":{"section":"x_calendar_8","provenance":{"source":"manual","actor":"synthetic reviewer","timestamp":"2026-10-18T00:00:00Z","market_data_ref":{"document_id":"","digest":"sha256:0000000000000000000000000000000000000000000000000000000000000000","as_of":null}},"quality":{"confidence":"high","human_review_required":false},"lifecycle":{"revision":1,"superseded":false}},"value":1}
```

