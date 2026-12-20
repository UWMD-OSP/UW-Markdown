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
asset_class: office
deal_stage: screening
status: in_progress
recommendation: pending
currency_code: USD
conventions:
  reserves_placement: below-noi
  exit_noi_basis: forward-12
quick_metrics:
  purchase_price: 10000000
  dscr_noi: 1.40
  dscr_noi_dscr_debt_service: actual
  dscr_ncf: 1.23
  dscr_ncf_dscr_debt_service: actual
  debt_yield_noi: 0.140
  debt_yield_noi_balance: loan-at-close
  debt_yield_ncf: 0.123
  debt_yield_ncf_balance: loan-at-close
flags: []
---

```json uw:section=property source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium
{"_meta":{"section":"property","provenance":{"source":"manual","actor":"test-fixture","agent_id":null,"agent_version":null,"timestamp":"2026-01-15T10:00:00Z","notes":null},"quality":{"confidence":"medium","human_review_required":false,"flags":[],"partial":false,"provisional":false},"lifecycle":{"revision":1,"superseded":false}},"rentable_square_feet":50000}
```
```json uw:section=noi_model source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium
{"_meta":{"section":"noi_model","provenance":{"source":"manual","actor":"test-fixture","agent_id":null,"agent_version":null,"timestamp":"2026-01-15T10:00:00Z","notes":null},"quality":{"confidence":"medium","human_review_required":false,"flags":[],"partial":false,"provisional":false},"lifecycle":{"revision":1,"superseded":false}},"coverage_period":{"start":"2028-01-01","end_exclusive":"2029-01-01","point_in_time":"closing"},"income":{"effective_gross_income":2000000},"expenses":{"real_estate_taxes":{"value":600000},"insurance":{"value":0},"management_fees":{"value":0},"payroll_benefits":{"value":0},"utilities":{"value":0},"repairs_maintenance":{"value":0},"contract_services":{"value":0},"marketing_advertising":{"value":0},"administrative":{"value":0},"professional_fees":{"value":0},"recurring_capital_expenditures":{"value":0},"operating_ex_reserves":600000,"total_operating_expenses":600000,"replacement_reserves":{"value":50000},"ti_lc":{"value":120000}},"net_operating_income":1400000,"net_cash_flow":1230000}
```
```json uw:section=debt_structure variant=base source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium
{"_meta":{"section":"debt_structure","provenance":{"source":"manual","actor":"test-fixture","agent_id":null,"agent_version":null,"timestamp":"2026-01-15T10:00:00Z","notes":null},"quality":{"confidence":"medium","human_review_required":false,"flags":[],"partial":false,"provisional":false},"lifecycle":{"revision":1,"superseded":false}},"_role":"senior","coverage_period":{"start":"2028-01-01","end_exclusive":"2029-01-01","point_in_time":"closing"},"annual_debt_service":1000000,"amortizing_sizing_annual_debt_service":1200000,"loan_amount":10000000,"opening_balance":9000000,"sizing_metrics":{"dscr_ncf":[{"value":1.23,"dscr_debt_service":"actual"},{"value":1.0250,"dscr_debt_service":"amortizing-constant"}]}}
```
```json uw:section=dcf source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium
{"_meta":{"section":"dcf","provenance":{"source":"manual","actor":"test-fixture","agent_id":null,"agent_version":null,"timestamp":"2026-01-15T10:00:00Z","notes":null},"quality":{"confidence":"medium","human_review_required":false,"flags":[],"partial":false,"provisional":false},"lifecycle":{"revision":1,"superseded":false}},"exit_analysis":{"exit_noi":1500000,"exit_cap_rate":0.06,"exit_value_gross":25000000}}
```
