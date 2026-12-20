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
currency_code: USD
conventions:
  reserves_placement: below-noi
  interest_accrual: 30/360us
quick_metrics:
  dscr_noi_dscr_debt_service: actual
  purchase_price: 10000000
  dscr_noi: 1.35
flags: []
---

```json uw:section=property source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium
{"_meta":{"section":"property","provenance":{"source":"manual","actor":"test-fixture","agent_id":null,"agent_version":null,"timestamp":"2026-01-15T10:00:00Z","notes":null},"quality":{"confidence":"medium","human_review_required":false,"flags":[],"partial":false,"provisional":false},"lifecycle":{"revision":1,"superseded":false}},"total_units":50}
```
```json uw:section=noi_model source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium
{"_meta":{"section":"noi_model","provenance":{"source":"manual","actor":"test-fixture","agent_id":null,"agent_version":null,"timestamp":"2026-01-15T10:00:00Z","notes":null},"quality":{"confidence":"medium","human_review_required":false,"flags":[],"partial":false,"provisional":false},"lifecycle":{"revision":1,"superseded":false}},"coverage_period":{"start":"2028-01-01","end_exclusive":"2029-01-01","point_in_time":"closing"},"income":{"effective_gross_income":135},"expenses":{"real_estate_taxes":{"value":0},"insurance":{"value":0},"management_fees":{"value":0},"payroll_benefits":{"value":0},"utilities":{"value":0},"repairs_maintenance":{"value":0},"contract_services":{"value":0},"marketing_advertising":{"value":0},"administrative":{"value":0},"professional_fees":{"value":0},"recurring_capital_expenditures":{"value":0},"replacement_reserves":{"value":0},"ti_lc":{"value":0},"operating_ex_reserves":0},"net_operating_income":135}
```
```json uw:section=debt_structure variant=base source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium
{"_meta":{"section":"debt_structure","provenance":{"source":"manual","actor":"test-fixture","agent_id":null,"agent_version":null,"timestamp":"2026-01-15T10:00:00Z","notes":null},"quality":{"confidence":"medium","human_review_required":false,"flags":[],"partial":false,"provisional":false},"lifecycle":{"revision":1,"superseded":false}},"coverage_period":{"start":"2028-01-01","end_exclusive":"2029-01-01","point_in_time":"closing"},"_role":"senior","scheduled_service":[{"start":"2028-01-01","end_exclusive":"2029-01-01","interest":100,"scheduled_principal":0,"segments":[{"start":"2028-01-01","end_exclusive":"2029-01-01","principal":1000,"annual_rate":0.1}]}],"scheduled_posting_basis":"per_payment","annual_debt_service":100}
```
```json uw:section=x_lender_covenant source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium
{"_meta":{"section":"x_lender_covenant","provenance":{"source":"manual","actor":"test-fixture","agent_id":null,"agent_version":null,"timestamp":"2026-01-15T10:00:00Z","notes":null},"quality":{"confidence":"medium","human_review_required":false,"flags":[],"partial":false,"provisional":false},"lifecycle":{"revision":1,"superseded":false}},"target":2}
```
