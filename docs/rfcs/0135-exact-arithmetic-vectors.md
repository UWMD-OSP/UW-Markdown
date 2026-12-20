---
rfc: 0135
title: Pin exact arithmetic and independent portable vectors
status: accepted
author: UWMD maintainers
created: 2026-12-20
affects:
  - format-spec
  - protocol-spec
  - core-library
  - conformance-corpus
  - tooling
---

# RFC 0135: Pin exact arithmetic and independent portable vectors

**Accepted.** Milestone 1, core specification and arithmetic. Baseline: `main` at `efd13a0c`.

## Post-review amendment

A reader preserves original numeric spellings. Decimal resource bounds apply
when an operand or a stated metric is consumed, not when the document is
parsed. For example, `1.1368683772161603e-13` in an extension survives
unchanged; a check using it refuses with `NUM-03` (invalid numeric syntax:
`NUM-02`). Independent checks proceed. Existing structural source rules,
including the I-JSON finite projection requirement, still apply.

Replace the six examples with all active codes and minor units in
[ISO 4217 List One, SIX, 2026-09-17](https://www.six-group.com/dam/download/financial-information/data-center/iso-currrency/lists/list-one.xml), pinned in Format §2.2. Only a claim needing minor units is
unverifiable for missing currency (`REQ-02`), unknown currency or an N.A.
minor unit (`REQ-05`). Never infer cents or replace an explicit `round_to`.

For a numeric statement, check its source token and decimal bounds before
resolving formula inputs. An out-of-bounds statement with missing operands
therefore reports `NUM-03`, not `missing_or_null_input`. In exact expressions,
a section object is not a scalar (`CALC-TYPE-001`). Only `section == null` and
`section != null` admit a bare section object as a presence guard, with the
identifier on the left and literal null on the right. See the shared
[claim vectors](../../conformance/vectors/exact-claims.json).

## Summary

Specify exact inputs, calculation boundaries and refusal states for core acquisition arithmetic. Require two independent implementations to pass the same hand-worked JSON cases. An expected answer MUST NOT come from the implementation being tested.

## Motivation

A toolmaker needs to know whether a penny came from the source, an intermediate rounding step or a different calendar. A lender checking February interest needs the numerator in days and the denominator in years, not an assurance that two workbooks agree. A sponsor should be able to change payment timing without losing two different cash events on the same date.

Protocol §VIII.5, `packages/uwmd-verify/src/calc/index.ts` and `calc/quantize.ts` in that package specify binary64 evaluation and decimal reporting. `implementations/python/uwmd_calc.py` imports its quantizer from `uwmd_numeric`. `AGENTS.md` invariant 4 ties starter parity to that evaluation model. `conformance/README.md` documents `--update`; `scripts/run-conformance.mjs` uses it to refresh expected outputs. Neither cross-host agreement nor refreshed output is an independent arithmetic oracle.

## Proposed change

### Tokens and calculation scope

Amend Format §§2.2, 4.5, 4.7, 4.26 and Appendix D, Protocol §§VIII.2, VIII.5 and VIII.9.1. `evaluateCalc` MUST dispatch by declared `model`. Move **all** linear and rational builtin formulas (including cap_rate, ltv, price_per_unit, annual_power_cost, coverage, accruals and subtotal comparisons) to `decimal-core-1` in verifier, starter and Python. Tag expressions requiring powers, xirr, xnpv or stochastic primitives `binary64-fdlibm-1`. A mixed expression uses that latter model; an exact consumer may import its result only at an expressly specified reported-decimal boundary, else `REQ-05`. No runtime fallback. Keep the contractual payment generator separate from exact addition of supplied payments. Do not reintroduce rounding of raw annual service in `capital-stack.ts:164–174` or derive monthly figures from rounded annual ones.

For numeric operands and stated values accept whole tokens `-?(0|[1-9][0-9]*)([.][0-9]+)?([eE][+-]?[0-9]+)?`. No leading plus, separators, percent signs, nonfinite values, quoted numbers or booleans. Rates are fractions. Preserve strings as strings. Synchronize `admitBlockJson`, YAML numeric admission, calculation literals and §VIII.5.1. Apply RFC 0079: effective scale = max(0, fractional digit count − signed exponent). Expand to plain notation preserving that scale, strip redundant integer zeros and normalize negative zero: `1.400e1` → `14.00`, `-0e-2` → `0.00`. Both mantissa and expanded numeral allow at most 38 digits including zeros; effective scale ≤18. Preflight token length ≤128 bytes and exponent magnitude ≤128 before expansion. Excess is `NUM-03`; malformed syntax is `NUM-02`. RFC 0137 retains spelling privately and carries canonical decimals as typed strings. Adapters MUST preserve scale evidence.

Read the token before any native float conversion. Represent the signed coefficient over ten to the scale. Evaluate the covered operations as exact rational arithmetic, reducing after each operation, positive denominator. Compare by exact cross multiplication. If a reduced numerator magnitude or denominator exceeds 4096 decimal digits, stop that check with `NUM-03`. Do not approximate, silently truncate or reassociate an expression. Evaluate ordered sums left to right. Bound numeric tokens before allocating large integers. Exact addition and multiplication are associative; order matters here because intermediate limits are observable. Follow the authored expression tree, reducing each node before testing the limit.

### Quantize only where named

Retain §VIII.5 half away from zero. For scale d ≥ 0 divide absolute numerator times 10^d by denominator; for d < 0 multiply denominator by 10^(−d) instead. Increment quotient iff twice the remainder meets or exceeds the divisor, restore sign except on zero and express in units of 10^(−d). `round_to` is integer 0–12. `round(x,d)` and TAX-03 `round_to_decimals` allow −12…12 (`round(-125,-1)` = −130). Invalid scales: `NUM-02/round_scale`. Report fractions at 6, multiples at 4, other nonmoney outputs at 6 unless the card specifies otherwise. Default monetary reporting and contractual posting use the pinned ISO 4217 minor-unit table in Format §2.2. For `$` dictionary cards omit the fixed `round_to: 2`; use the document currency minor units instead. Resolve `currency_code` under Format §2.2; no locale inference. Missing identity after resolution: `REQ-02`; unsupported code: `REQ-05`, no two-place fallback. Outputs beyond 38 digits: `NUM-03`, never truncate. Use RFC 0136 diagnostics: `NUM-02` constraints `decimal_grammar`, `calendar_date`, `interval_order` for syntax, bad dates and reversed, empty or overlapping accruals respectively.

- Keep exact intermediates through a formula, including day fractions and ratios. Explicit `round` establishes a boundary. Report once; displays are not new inputs. Bind stated precision per §VIII.5.1: compare the raw formula at `min(max(authored_scale, minimum_stated_decimals), round_to)` and quantize an overprecise statement only to `round_to`. Missing scale evidence is `REQ-06`.
- For contractual payment schedules require `posting_basis: per_payment | period_total`. For `per_payment`, sum exact accrual segments per payment, post once to currency minor units, then total posted rows. For `period_total`, sum unrounded segments across the declared period and post once. Never sum rounded displays. An absent posting rule blocks reconstruction, not addition of already posted amounts. Recompute derived coverage from posted service and the exact reconstructed income, not displayed ratios.
- Archive reported decimals including scale as strings in typed result slots. Commit the record via RFC 0137 Envelope 3.0; bind outputs separately in receipt results. Refuse success digests on representation loss. Input limits prevent admission; intermediate/output limits block only affected arithmetic.

### Dates and periods

Require real proleptic Gregorian `YYYY-MM-DD`, years 0000–9999. A month key `YYYY-MM` names a month, not an instant. Reject time suffixes on dates; timestamps require explicit offsets and MUST NOT silently become business dates. Use `[start,end_exclusive)`, strictly increasing for accrual. Anchor monthly boundaries to the original day, clamping to month length; an explicit `end_of_month:true` uses every month end, including the anchor. Require a matching month-end anchor (`NUM-02/end_of_month_anchor` otherwise). Never chain February's clamp into March. Identify stubs explicitly with actual bounds. Do not annualize them by guessing frequency. Preserve same-day cash rows and source order; equal dates have zero elapsed time, not a valid positive accrual interval.

Use the closed §VIII.9.1 names for RFC 0138 `interest_accrual`, independent of discounting. `actual/360` and `actual/365f` count elapsed calendar days, including leap day, over fixed 360 and 365. For `30/360us`, change starting 31 to 30, then ending 31 to 30 only if adjusted start is 30. Compute `360 × year difference + 30 × month difference + adjusted end day − adjusted start day` with no February exception. For this model divide exactly; retain §VIII.9.1 binary64 division only for `binary64-fdlibm-1`. Split at principal or rate changes; apply events at the start of their effective date. For a constant segment, interest equals opening outstanding principal times annual rate times day fraction. No implied compounding or floor. A positive civil interval with zero adjusted days is valid: 2028-01-30 to 2028-01-31 under `30/360us` posts zero interest.

### Worked examples and edge cases

From 2028-02-01 to 2028-03-01, $1,000,000 at 6% earns $60,000 annually. The three conventions above give 29/360, 29/365 and 30/360, or $4,833.33, $4,767.12 and $5,000.00. Dividing by twelve would hide the first two differences. Two $0.005 payments post $0.02 separately but $0.01 together. At two decimals, 1.34495 gives 1.34; going through 1.3450 first produces a false 1.35.

| Input | Required outcome |
|---|---|
| Operand omitted / explicitly nullable null | `REQ-02` / `REQ-03`; no implicit zero, propagate through required sums |
| Null in nonnullable field / empty numeric string | Structural error, not missing evidence |
| Zero numerator, positive denominator | Verified against stated zero |
| Zero divisor including 0/0 | `unverifiable`, `NUM-01`; never infinity or zero |
| Negative NOI / negative principal | Preserve signed loss / `NUM-02/nonnegative` |
| Negative annual rate | Signed interest (including RFC 0138 rows); negative aggregate service is not a DSCR denominator (`NUM-02/positive_denominator` for a supplied invalid denominator) |
| −1.005 dollars / 0.0500005 fraction | −1.01 / 0.050001 |
| 2027-02-29 / overlapping accrual rows | Reject, never normalize or double count |
| Same-day contribution and return | Preserve both even when net zero |

### Portable vector contract

Store UTF-8 JSON under `conformance/vectors/`. As in patch decimal slots, **vector decimal operands and answers are strings** matching the grammar, typed by the operation schema, so an ordinary JSON loader cannot round them. Only bounded counts and scales are JSON integers. Keep absent members absent. One complete case:

```json
{
  "schema":"uw-vector-1","id":"interest-leap-360","model":"decimal-core-1",
  "operation":"simple_interest","inputs":{
    "principal":"1000000.00","annual_rate":"0.06",
    "start":"2028-02-01","end_exclusive":"2028-03-01",
    "interest_accrual":"actual/360","posting_basis":"period_total"
  },
  "unit":"USD","scale":2,"statement":"4833.33",
  "expected":{"state":"verified","value":"4833.33","codes":[]},
  "derivation":"60000 times 29 over 360 = 1740000/360; round once to cents."
}
```

Publish closed per-operation schemas. Require unique IDs, explicit model, inputs, expected state, ordered codes and derivation. Use `simple_interest`, `quantize`, `coverage`, `income_identity`, `assess_record`, `canonicalize` and `patch` as operation discriminators. For record operations, `inputs` carries repository-relative fixture paths within the suite and `expected` names reviewed report or byte fixtures. Refuse path traversal and undeclared operations. For numeric operations require a fixed-scale value on success; omit it when undefined. Include paths for diagnostics, and raw source text for invalid-token cases. Never substitute JSON null for missing fields.

## Compatibility analysis

Breaking change in prelaunch 4.x. Amend invariant 4 explicitly for covered arithmetic; retain starter recalculation tests, not Excel as launch gate. Reader preserves tokens, Verifier executes the declared model, optional solvers keep separate claims. No compatibility mode. Reserve 5.0 for launch.

## Conformance impact

Index hand-reviewed cases in `conformance/corpus-index.json`. Add dedicated `simple_interest` vectors for all three February results, zero-day and negative-rate rows. Keep `conformance/cash-flow/calc-day-count-trio/decl.json` (XIRR) only in `binary64-fdlibm-1`. Cross-check `conformance/calc/fixtures/data-center-module-dependency-rounding/expected-result.json`: round 999.987 × 1.234567 × 8760 to 10,814,666 before multiplying by 0.08765 → 947905.4749 → 947905.47. Add year-zero leap, exponent, currency, tie, limit, invalid anchor, missing precision, unsupported model, mutation and RFC 0136–0138 cases. Require independent reviewer arithmetic. `--update` MUST refuse vector writes; CI checks byte identity before and after update mode and fails missing, skipped or duplicate cases.

## Reference implementation

Add `ExactDecimal` and an internal exact evaluator behind `evaluateCalc` to `@uwmd/verify`, alongside `packages/uwmd-verify/src/calc/{quantize,day-count}.ts`. Independently implement Python rational evaluation beside `implementations/python/uwmd_numeric.py`. Each runner MUST consume identical files offline, compare exact strings, states and codes to the reviewed answers, and report each ID. Test deliberate wrong answers fail both runners. Neither host calls the other.

## Alternatives considered

Decimal printing after binary evaluation cannot recover lost input digits. A tolerance hides rounding mistakes. A fixed intermediate precision makes near-ties depend on operation order.

## Review disposition

Adopt model dispatch, signed accruals, currency table, boundary codes and separate day-count fixtures. Keep year 0000 (`date-04-valid-year-0000-leap`). Reject the suggested exponent ban: `parser.ts:70` admits exponents and `calc/stated-precision.ts:17–21` already defines their precision; bounded expansion suffices. Defer iterative yield convergence and multiple-root rules to Milestone 2.

## Prior art

RFC 0079 defines stated precision. RFC 0034 and Protocol §VIII.9.1 supply calendar rules; this proposal changes the arithmetic boundary, not their day counts.
