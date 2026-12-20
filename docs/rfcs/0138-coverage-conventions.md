---
rfc: 0138
title: Declare conventions and split coverage by income basis
status: draft
author: UWMD maintainers
created: 2026-12-20
affects:
  - format-spec
  - protocol-spec
  - core-library
  - conformance-corpus
  - tooling
---

# RFC 0138: Declare conventions and split coverage by income basis

**Draft.** Milestone 1, core specification and arithmetic. Baseline: `main` at `8af991ecc`.

## Summary

A loan quote can show actual and amortizing coverage side by side. Verify each stated ratio on its own operands. Test the lender’s choice of constraint separately. Trace a discrepancy back to income, service or selection instead of treating matching ratios as proof of every input.

## Motivation

A toolmaker importing a quote cannot tell from “1.40×” whether the lender deducted replacement reserves. An analyst could meet a threshold in the acquisition model and miss it on the same loan application. The receiving lender needs to identify the disputed deduction, not just see a red number.

`spec/metrics/builtin.json` and `packages/uwmd-verify/src/builtin-packs/multifamily.ts` define `dscr` and `debt_yield` using stated NOI over annual service and loan amount respectively. `packages/uwmd-verify/src/metric-dictionary.ts` binds `debt_structure.sizing_metrics.dscr_underwritten`. Format §§4.5 and 4.7 supply a reserve line and a service total. Dividing those stated totals cannot detect a reserve counted twice upstream.

## Proposed change

### Declare the record's choices

Add one top-level `conventions` mapping to Format §2.2 frontmatter (Envelope `/frontmatter/conventions`). Example, not defaults:

```yaml
conventions:
  reserves_placement: below-noi
  dscr_basis: ncf
  dscr_debt_service: amortizing-constant
  interest_accrual: actual/360
  exit_noi_basis: forward-12
  debt_yield_income: noi
  debt_yield_balance: loan-at-close
  ltv_basis: purchase-price
```

Use RFC 0092 `uwmd.pro-forma.l1.1` unchanged as the single vocabulary. Generate frontmatter, profile and relationship validators and schemas from one registry (`pro-forma.ts:58–74`). In frontmatter only, encode `debt_yield_basis` as the two scalar keys shown, both or neither. Reassemble before inheritance; reject nested frontmatter. `reserves_placement`: `above-noi | below-noi`; `dscr_basis`: `noi | ncf`; `dscr_debt_service`: `actual | amortizing-constant`; `interest_accrual`: `actual/360 | actual/365f | 30/360us`; `exit_noi_basis`: `trailing-12 | forward-12`; `debt_yield_basis`: closed pair `income: noi | ncf`, `balance: loan-at-close | balance-at-period`; `ltv_basis`: `purchase-price | underwritten-value | total-project-cost`. A supplied LTV choice must match, never fill, the loan's own basis. No aliases.

Native checks use frontmatter; pro-forma relationships inherit frontmatter, then apply profile and finally relationship overrides, by whole key. Never let a relationship change a native statement. Apply RFC 0092 conflict accounting to shared targets via RFC 0136 `assessRecord`. No new L1 procedures. Reject invalid enums and null choices. An absent necessary convention gives `unverifiable`, `REQ-01`, exact path and allowed values; unrelated omissions do not block. Never infer from numerical ties.

### Reconcile operations first

For the same current §4.5 `noi_model`, E = `income.effective_gross_income`; B = new `expenses.operating_ex_reserves`; R = `expenses.replacement_reserves.value`; T = new `expenses.ti_lc.value` (tenant improvements and leasing commissions); C = new `expenses.recurring_capital_expenditures.value`; O = `expenses.total_operating_expenses`. Use nonnegative annual expense magnitudes. T and C are disjoint below-NOI provisions, excluding reserve-funded amounts already recognized. No debt, escrow transfers or nonrecurring projects. Every class, including multifamily, MUST state both T and C for reconstruction; write `{"value":0}` for each absent cost. Update §4.5 template and fixtures. Missing or nullable null required operands return `REQ-02` or `REQ-03`, never zero.

Require matching `coverage_period:{start,end_exclusive,point_in_time}` on model and loan for paired coverage; use document currency, scenario and property context, not duplicate identifiers. End is start plus twelve months anchored and clamped per RFC 0135 (2028-02-29 → 2029-02-28). Point is `closing | stabilization`; check against §4.7 facility availability (omitted loan point covers both, RFC 0098). No merging variants or annualizing stubs.

1. Reconcile B to the sum of §4.5 operating `.value` lines from `real_estate_taxes` through `professional_fees`, each once. With complete detail use the sum even if B is wrong. Otherwise check ratios conditionally on stated B and mark composition unverifiable, listing gaps. Never add subtotals, per-unit fields or reassessment detail. For non-multifamily records using a different class breakdown, B alone is an admissible input: do not demand dummy §4.5 lines or claim to verify its composition. A complete §4.5 breakdown still takes precedence. Exclude class reserves (including hospitality `ffe_reserve` and housing `replacement_reserve`) from B; map them once to R, not to an additional deduction. Class-specific breakdowns are not themselves verified by this procedure.

2. Above NOI: O = B + R. Below NOI: O = B. Compare stated O to that reconstruction.
3. NOI = E − reconstructed O. Check `net_operating_income`. Add `net_cash_flow` = NOI − (R if below, otherwise 0) − T − C. Deduct each provision once. Missing T or C blocks NCF reconstruction, not NOI. Neither stated subtotal is needed to derive its value.
4. Compare each statement independently. Report failed dependencies beside matching downstream figures. No free-form deductions; lender haircuts require namespaced extension cards.

### Bind the four dictionary cards

Replace generic `dscr` and `debt_yield` IDs and retire `dscr_underwritten`. Reject retired canonical statements (`CHK-03`), not RFC 0092 descriptive family names. Publish four `decimal-core-1` cards citing §§4.5, 4.7, Protocol §§II.2, VIII.5.1, RFC 0092 and these vectors:

| ID | Reconstructed numerator | Denominator | Unit, report/minimum decimals |
|---|---|---|---|
| `dscr_noi` | NOI | S | x, 4/2 |
| `dscr_ncf` | NCF | S | x, 4/2 |
| `debt_yield_noi` | NOI | L | fraction displayed %, 6/3 |
| `debt_yield_ncf` | NCF | L | fraction displayed %, 6/3 |

In `quick_metrics` keep each ID numeric with one required sibling `<id>_dscr_debt_service` or `<id>_balance`. In `debt_structure.sizing_metrics` use nonempty arrays under each ID, one entry per distinct selector. Example:

```json
{"dscr_ncf":[{"value":1.35,"dscr_debt_service":"actual"},{"value":1.1250,"dscr_debt_service":"amortizing-constant"}]}
```

Add `statement_bindings.array_entries` keyed by split ID, e.g. `{"dscr_ncf":{"value":"value","selector":"dscr_debt_service"},"debt_yield_noi":{"value":"value","selector":"balance"}}`. Repeat by family for both suffixes. For these IDs replace generic output aliases with sizing, in-place and shock homes below. Dictionary and pro-forma bind each indexed `/value` and quick scalar to its sibling selector (registry enums), never the array. Check every occurrence with placement and its own evidence, **without** `dscr_basis` or `debt_yield_basis`. Require one matching senior. L is positive `loan_amount` at closing for `loan-at-close`, or new §4.7 `opening_balance` at window start for `balance-at-period`; never substitute net funding or appraised value.

S is §4.7 `annual_debt_service` for actual or new `amortizing_sizing_annual_debt_service` for amortizing-constant. An explicit ratio requires `reserves_placement`, matched context, its indicated numerator and denominator, not a binding election. When only the matching §4.5 subtotal is supplied, compare conditionally against it and report missing reconstruction evidence separately; a ratio match cannot certify income. A positive quoted total suffices for division, not verification of the payments. If complete, prefer the corresponding `scheduled_service` or `amortizing_sizing_service` row sum and independently compare its total. Keep gaps visible even when using a quote. Never substitute between bases. Actual includes contractual IO phases; sizing illustrates level amortizing payments from inception with positive aggregate principal. Test the aggregate, not equality of row payments or positive principal in every row: accrual and posting can vary. Zero aggregate principal makes the sizing schedule unverifiable (`REQ-05`, `positive_aggregate_principal`), not a zero denominator. Exclude payoff, balloon, fees and voluntary prepayments.

Each ordered payment row has `start,end_exclusive,interest,scheduled_principal`; cover the window contiguously without overlap. Principal is nonnegative; interest is signed for negative rates. Sum signed interest plus principal. Zero denominator: `NUM-01`; negative supplied or derived denominator: `NUM-02/positive_denominator`. For independent interest checks use optional ordered `segments` partitioning each row with `{start,end_exclusive,principal,annual_rate}`. Require `interest_accrual` and a per-schedule `scheduled_posting_basis` or `amortizing_sizing_posting_basis` per RFC 0135. Compare each payment for `per_payment`, only aggregate interest for `period_total`. Missing segments or day count do not block addition. Keep modeled stabilized service separate (`capital-stack.ts:164–174`).

### Sizing, collateral checks and exit

Only sizing-driver and binding checks require the relevant record selectors: DSCR uses `dscr_basis` and `dscr_debt_service`; yield uses both `debt_yield_basis` members. `binding_constraint` accepts `ltv`, `ltc` or a split ID. A contradictory suffix fails even on ties (`CHK-01`, expected and actual IDs, no unit). Add `ltc` and `max_loan_at_ltc` to sizing metrics. Keep `max_loan_at_dscr`, `max_loan_at_debt_yield`, `headroom_dscr`, `headroom_debt_yield_bps` tied to their selected entries. Replace `dscr_inplace` and `debt_yield_inplace` as shown. Each `sizing_metrics.inplace` object requires `coverage_period` and one or more split arrays. Each supplied `debt_structure.stress_dscr` shock (`plus_100bps`, `plus_200bps`, `plus_300bps`) uses the loan period and one or both DSCR arrays only.

```json
{"sizing_metrics":{"inplace":{"coverage_period":{"start":"2028-01-01","end_exclusive":"2029-01-01","point_in_time":"closing"},"debt_yield_noi":[{"value":0.140,"balance":"loan-at-close"}]}},"stress_dscr":{"plus_100bps":{"dscr_ncf":[{"value":1.20,"dscr_debt_service":"actual"}]}}}
```

Require distinct matching in-place/stressed operands. Put the optional §4.5 `income`, `expenses`, `net_operating_income`, `net_cash_flow` and §4.7 service totals, schedules and posting bases directly beside each home's arrays. In-place also admits `loan_amount` and `opening_balance`. Resolve these operands only within that object, never from an external model or underwritten loan. Use the same typed reconstruction and conditional quotation rules. Standalone dictionary verification without supporting checks must refuse a subtotal-only numerator. No underwritten substitution. Without an independent threshold/formula, a cap or headroom is unverifiable (`REQ-05`) even with a matching selector. Compare binding amount to minimum of the complete declared applicable maxima; accept ties, flag missing maxima unverifiable. This checks selection, not loan origination.

Update Format §§5.2–5.3 and `validator.ts`: apply existing FV-03 yield and FV-04 DSCR bands to every split quick and underwritten entry separately, preserving flag vs escalation. Rework CC-05 per numerator: compare `debt_structure.underwritten_noi` or new `underwritten_ncf` to matching reconstructed income, never generic `noi_used_for_dscr`. Preserve RFC 0119 warning thresholds (>1% for positive reference, >500 currency units otherwise); do not use flag tolerances for exact comparisons.

§4.9 `dcf.exit_analysis`: verify only `exit_value_gross = exit_noi / exit_cap_rate` with positive fraction and declared `exit_noi_basis`. Zero cap gives `NUM-01`; reject negative caps. Record the basis; do not certify the window, forecast or monthly NOI. An explicit `exit_noi_measure: ncf` requires a different relationship, not the NOI card.

### Worked examples and plausible errors

With $2,000,000 EGI, $600,000 B and $50,000 R below NOI and T = C = 0, O is $600,000, NOI $1,400,000 and NCF $1,350,000. At $1,000,000 scheduled IO service, 1.40× NOI and 1.35× NCF both verify. Labeling 1.40× NCF fails. Move R above: O becomes $650,000 and both numerators are $1,350,000. A second deduction gives 1.30× and fails, even if every subsequent worksheet cell agrees.

Office, same E, B and below-NOI R: NOI $1,400,000 less reserves $50,000, TI/LC $120,000 and recurring capex $0 gives NCF $1,230,000. At $1,000,000 service, `dscr_noi` = 1.40× and `dscr_ncf` = 1.23×. A reserves-only 1.35× fails.

Back at T = C = 0, at $1,200,000 sizing service, NCF coverage is 1.1250×, not 1.35×. On $10,000,000 loan amount the below-NOI yields are 14% and 13.5%; using a $9,000,000 balance gives 15%, correct only for balance-at-period. At 6% exit cap, $1,500,000 forward NOI gives $25,000,000, not the $23,333,333.33 from $1,400,000 trailing.

| Edge case | Required result |
|---|---|
| Zero R, placement missing | Require placement despite numerical tie |
| Negative NOI, positive S | Preserve negative coverage |
| Zero S or L | Undefined, `NUM-01`, never infinity |
| Two eligible seniors | `REQ-04`; do not pick the largest |
| Gap in sizing rows | Require missing interval; scheduled result cannot fill it |
| Reserve escrow draw | Not another expense or negative provision |

## Compatibility analysis

Breaking prelaunch 4.x change, no compatibility layer. Reader admits new fields, Verifier checks every supported statement, optional forecasting profiles retain separate schedule-generation claims. Change Format, Protocol, schemas, bindings, packs, receipt inputs and starter displays together. Reserve 5.0 for launch.

## Conformance impact

Revise `conformance/metrics/statement-homes/cases.json`, `conformance/metrics/expected.json` and `conformance/documents/fixtures/01-minimal-screening.uwx.md`. Add `conformance/vectors/coverage/` with each worked pair, crossed basis selectors, duplicate senior, omitted choice one at a time, IO transition, wrong period and a correct ratio hiding a failed subtotal. Require both readers to identify the first wrong figure and still check independent claims.

## Reference implementation

Update `@uwmd/verify` types, protocol, pro-forma, metric dictionary, verification, validator, receipt inventory, schemas and Python together. Gate all 11 income packs: multifamily, industrial, office, retail, mixed-use, self-storage, hospitality, manufactured-housing, student-housing, senior-housing, data-center. Assert dictionary identity, both service entries, missing selector isolation, typed deductions, signed rows, flags and CC-05. Land stays excluded.

## Alternatives considered

A generic ratio plus a label loses its meaning in a column export. Always subtracting reserves double counts above-NOI records. Four IDs without service selection still let an IO payment pass for amortizing sizing.

## Review disposition

Reconciled with RFCs 0135–0137 on `8af991ecc`. Apply decimal-core-1 token and intermediate limits per claim (NUM-03); require known currency for monetary posting (REQ-02/05), not for dimensionless division. Keep signed interest. Use RFC 0136 registered parameters, including string expected/actual on CHK-01 and no unit on selector conflicts. Retain numeric assessment projections pending #672; no per-size intake unit changes (#669). Use Envelope 3.0 RFC 6901 paths with `/content` for block data, a variant segment only for variant maps and the nearest absent ancestor for missing evidence. Preserve exact source decimals; no carrier version change.

Office negative controls: 1.28× omits reserves, not a second deduction. Deducting reserves twice gives 1.18×. Both fail alongside 1.35×.


Appendix D (Format:4898,4927) limits nesting and flow syntax. `yaml-scalar.ts:118` and `parser.ts:342–349` reject flow with `UNSUPPORTED_YAML_FEATURE`; `parser.ts:305` skips nested list items. Keep frontmatter flat. Adopt one registry, parallel service bases, typed line reconciliation and scalar exit scope. Bring TI/LC and recurring capex forward from the proposed Milestone 2 deferral: otherwise office NCF is misstated. Clarification: the loan availability rule is Format line 2073, not 2020; the eleven packs are confirmed by `builtin.json` entries, not the precision test alone.

## Prior art

RFC 0132 separates occupancy measures. RFC 0126 provides a class-specific income identity; retain its land rules rather than inferring a loan from carry costs.
