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
flags: []
---

```json uw:section=property source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium
{"_meta":{"section":"property","provenance":{"source":"manual","actor":"test-fixture","agent_id":null,"agent_version":null,"timestamp":"2026-01-15T10:00:00Z","notes":null},"quality":{"confidence":"medium","human_review_required":false,"flags":[],"partial":false,"provisional":false},"lifecycle":{"revision":1,"superseded":false}},"total_units":50}
```
```json uw:section=valuation source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium
{"_meta":{"section":"valuation","provenance":{"source":"manual","actor":"test-fixture","agent_id":null,"agent_version":null,"timestamp":"2026-01-15T10:00:00Z","notes":null},"quality":{"confidence":"medium","human_review_required":false,"flags":[],"partial":false,"provisional":false},"lifecycle":{"revision":1,"superseded":false}},"series":[{"period":"Y2","value":50}]}
```
```json uw:section=dcf source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium
{"_meta":{"section":"dcf","provenance":{"source":"manual","actor":"test-fixture","agent_id":null,"agent_version":null,"timestamp":"2026-01-15T10:00:00Z","notes":null},"quality":{"confidence":"medium","human_review_required":false,"flags":[],"partial":false,"provisional":false},"lifecycle":{"revision":1,"superseded":false}},"pro_forma":{"profile":"pro-forma","level":"L1","convention_registry":"uwmd.pro-forma.l1.1","rows":[{"address":{"section":"valuation","variant":null,"pointer":"/series/0/value"},"kind":"computed"},{"address":{"section":"valuation","variant":null,"pointer":"/series/0/value"},"kind":"computed"}],"relationships":[]}}
```
