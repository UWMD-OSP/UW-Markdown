---
uw_version: "3.0"
deal_id: TEST-MIN-001
deal_name: "Minimal Screening Fixture"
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
  dscr: 1.35
flags: []
---

```json uw:section=property source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium
{"_meta":{"section":"property","provenance":{"source":"manual","actor":"test-fixture","agent_id":null,"agent_version":null,"timestamp":"2026-01-15T10:00:00Z","notes":null},"quality":{"confidence":"medium","human_review_required":false,"flags":[],"partial":false,"provisional":false},"lifecycle":{"revision":1,"superseded":false}},"total_units":50}
```
```json uw:section=noi_model source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium
{"_meta":{"section":"noi_model","provenance":{"source":"manual","actor":"test-fixture","agent_id":null,"agent_version":null,"timestamp":"2026-01-15T10:00:00Z","notes":null},"quality":{"confidence":"medium","human_review_required":false,"flags":[],"partial":false,"provisional":false},"lifecycle":{"revision":1,"superseded":false}},"net_operating_income":135}
```
```json uw:section=debt_structure variant=base source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium
{"_meta":{"section":"debt_structure","provenance":{"source":"manual","actor":"test-fixture","agent_id":null,"agent_version":null,"timestamp":"2026-01-15T10:00:00Z","notes":null},"quality":{"confidence":"medium","human_review_required":false,"flags":[],"partial":false,"provisional":false},"lifecycle":{"revision":1,"superseded":false}},"annual_debt_service":100}
```
```json uw:section=x_lender_covenant source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium
{"_meta":{"section":"x_lender_covenant","provenance":{"source":"manual","actor":"test-fixture","agent_id":null,"agent_version":null,"timestamp":"2026-01-15T10:00:00Z","notes":null},"quality":{"confidence":"medium","human_review_required":false,"flags":[],"partial":false,"provisional":false},"lifecycle":{"revision":1,"superseded":false}},"target":2}
```
