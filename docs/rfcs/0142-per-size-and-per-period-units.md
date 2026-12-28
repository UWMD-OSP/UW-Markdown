---
rfc: 0142
title: State per-size and per-period units with one closed grammar
status: draft
author: UWMD maintainers
created: 2026-12-26
affects:
  - format-spec
  - protocol-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0046
  - 0135
  - 0136
---

# RFC 0142: State per-size and per-period units with one closed grammar

**Draft.** Design proposal for issue #669, deferred by RFC 0138 ("no per-size
intake unit changes"). No normative text, schema or implementation changes
with this document. **[M]** marks a maintainer decision. Underwriting
practice choices and their rationale remain proposals under "Proposed
practice choice".

## Open before acceptance

- Complete the authoritative registry mapping, including unknown paths, old reserve-unit spellings, ADR and RevPAR.

## Summary

Give an incoming unit a closed grammar, `CCY[/size][/period]`, and let a
dictionary card say what it is measured per. An `EUR/unit`, `EUR/bed/month`
or `EUR/kW/month` declaration can then be checked exactly, and a wrong
denominator, period or currency is refused rather than converted.

## Motivation

- Format § 2.2d and Protocol § III.6 already define `{CCY}/year`,
  `{CCY}/month` and `{CCY}` for an `intake` or patch unit (`UNIT-01`). The
  period is chosen by field name: `assessment.ts` lists `base_rent_annual`,
  `annual_debt_service`, `base_rent_monthly`, `monthly_debt_service`.
- Every per-size metric in `spec/metrics/builtin.json` (`price_per_unit`,
  `price_per_key`, `noi_per_sqft`, `rent_per_bed_monthly`,
  `power_cost_per_kw_month`, …) has `unit: "$"`. The denominator and period
  live only in the id.
- So the expected unit of `quick_metrics.price_per_sqft` is the bare
  currency. An honest `EUR/sqft` is refused with `UNIT-01`, and a bare `EUR`
  on a per-bed monthly figure is accepted.
- §§ 4.16 and 4.19 use a different, unvalidated vocabulary
  (`dollar_per_unit`, `dollar_per_sqft`) with no period.

## Proposed change

| | Choice A — closed string grammar plus `per` on the card (recommended) | Choice B — structured unit object | Choice C — free compound strings compared for equality |
|---|---|---|---|
| Shape | `"unit": "EUR/bed/month"` | `"unit": {"currency":"EUR","size":"bed","period":"month"}` | any string containing `/` |
| Makes impossible | a size or period outside the list (for example `sqm`, `quarter`) until the list is extended; unit conversion | the existing `USD/year` string form; one spelling per unit unless member order and nulls are also fixed | catching `EUR/units`, `EUR/kw/month` or `EUR/month/bed` as errors: each is merely a different unit |

### Choice A in full

**Grammar** (case-sensitive, no spaces, no trailing slash):

```
unit     = currency [ "/" size ] [ "/" period ]
currency = 3 uppercase ASCII letters, equal to frontmatter currency_code
size     = "unit" | "sqft" | "key" | "bed" | "site" | "acre" | "kW"
period   = "year" | "month"
```

The existing `USD/year`, `USD/month` and `USD` are the forms with no size.

**Dictionary card** (`metric-dictionary.schema.json`): one optional closed
member beside `unit`; `unit` stays `"$"`, so the currency minor-unit rounding
and the `round_to` rule of Protocol § VIII.5 do not move.

```json
{ "id": "price_per_unit", "unit": "$", "per": { "size": "unit" } }
{ "id": "rent_per_bed_monthly", "unit": "$", "per": { "size": "bed", "period": "month" } }
{ "id": "power_cost_per_kw_month", "unit": "$", "per": { "size": "kW", "period": "month" } }
```

`per` is `{ "size"?: <size>, "period"?: <period> }` with at least one member,
admitted only when `unit` is `"$"`.

**Rules.**

1. The expected unit of a path is the document currency, then `/size` and
   `/period` from the bound card's `per`. For a Format field with a period in
   its definition (annual and monthly rent and debt service) the same `per`
   is recorded in one registry; the field-name list is removed.
2. A declared unit that differs from the expected string is `UNIT-01` with
   `expected_unit` and `actual_unit`. Drafted, pending a decision: a unit
   containing `/` that does not match the grammar is `UNIT-01` on any path.
3. Nothing is converted. A yearly figure declared on a monthly card is a
   mismatch, not a value to divide by twelve.
4. A bare number still has no verified unit, and no unit is inferred from
   magnitude or label (Format § 2.2d, unchanged).
5. **The document states the period.** A per-area or per-unit amount that
   recurs is declared with its period. The period is never inferred from
   the market the property is in, from the asset class or from the size of
   the number, and a unit with a size and no period on a card that has a
   period is `UNIT-01` like any other mismatch.

### Worked documents

Figures by hand; document currency EUR.

**U1 — ordinary.** 84 units bought for 12,600,000: 12,600,000 ÷ 84 =
150,000.00, declared `EUR/unit`. 240 beds with annual rent 1,872,000:
1,872,000 ÷ 240 ÷ 12 = 650.00, declared `EUR/bed/month`. Tenant base rent
`EUR/year`; purchase price `EUR`. Expected: no finding; both values verified.

**U2 — edge: spelling.** 1,200 kW with a monthly power cost of 151,200:
151,200 ÷ 1,200 = 126.00, `EUR/kW/month`, accepted. Each of these is
`UNIT-01`: `EUR/kw/month` (case), `EUR/month/bed` (order), `EUR/unit/`
(trailing slash), `EUR / unit` (spaces), `EUR/units` (plural), `EUR/sqm`
(size not in the list).

**U3 — must be refused.** The same 240 beds stated as 7,800.00 (650 × 12)
with `EUR/bed/year` on the monthly card: `UNIT-01`, expected
`EUR/bed/month`; the value check also fails, 650.00 against 7,800.00.
`USD/unit` in the EUR document: `UNIT-01`, expected `EUR/unit`. Bare `EUR` on
`price_per_key`: `UNIT-01`, expected `EUR/key` (accepted today). `EUR/unit`
on the purchase price: `UNIT-01`, expected `EUR`.

**U4 — must be refused: the period left to the reader.** Two rents on
10,000 sq ft, each stated as 30.00. On a card per sq ft per year the rent is
300,000 a year: 300,000 ÷ 10,000 = 30.00. On a card per sq ft per month it
is 3,600,000 a year: 3,600,000 ÷ 10,000 ÷ 12 = 30.00. Both are declared
`EUR/sqft`. Expected: `UNIT-01` on each, expected `EUR/sqft/year` and
`EUR/sqft/month`. The two numbers are equal and a factor of twelve apart in
money, so neither the figure nor a market habit can stand in for the
declaration.

### Rationale from the worked documents

U1 needs a period with no size for `EUR/year`, so the proposed `per` grammar
requires at least one member rather than requiring `size`. U2 separates
comparison against a bound card from grammar admission on unknown paths.
U4 shows that a missing period is distinguishable by the same exact string
comparison. The authoritative mapping remains an acceptance decision.

## Scope of the proposal

Prelaunch 4.x; no compatibility layer. Reader tier is unaffected; Verifier
tier changes the expected unit of every per-size path, so a bare currency
declared on one becomes `UNIT-01`. The dictionary schema, `builtin.json`,
the generated dictionary, the assessment and patch unit rule in both hosts
and Format § 2.2d change together.

## Conformance impact

`conformance/vectors/verdicts/cases.json` keeps its four intake cases
unchanged (`USD/month`, `USD/year` in a EUR document, `EUR/year`, empty
currency). New cases: U1–U4 row for row, plus one per size token and one
dictionary-schema rejection for `per` on a non-`$` card.

## Reference implementation

Follow-up. **Files affected:** `spec/metrics/builtin.json` and its schema,
the generated `metric-dictionary.ts`, `assessment.ts`, the starter
`input-patch.ts`, Python `uwmd_assessment.py`. **API surface:** a `per`
member on the dictionary entry type and one exported unit parser.
**Test plan:** the cases above in both hosts; a test that every builtin id
containing `per_`, `psf`, `adr` or `revpar` either has `per` or is listed as
deliberately without one.

## Alternatives considered

Choices B and C are in the table. Replacing `"$"` by `"$/unit"` in the
dictionary `unit` was also considered and rejected: the minor-unit rule, the
dictionary schema and at least two starter files test the exact string `"$"`.

## Unresolved questions

- **[M]** Size tokens are singular here; the primary-size units in the
  dictionary are `units`, `keys`, `beds`, `sites`, `acres`.
- **[M]** Whether §§ 4.16 and 4.19 (`dollar_per_unit`, `dollar_per_sqft`)
  adopt this grammar. An example labels a reserve "($/unit/yr)" with unit
  `dollar_per_unit`, which loses the year.
- **[M]** Whether `adr` and `revpar` are per `key` and per which period, or
  stay without `per`; `density_per_usable_acre` is a count per acre and has
  unit `x`.
- **[M]** Square metres. The Format has no metric-area field, so `sqm` is
  refused here rather than half-supported.
- **[M]** Rule 2 on paths with no registered unit (today any string passes).

## Proposed practice choice

| Question | Proposed choice | Reason | Source |
|---|---|---|---|
| Whether a per-area rent is per year or per month by default in a given market | The document must state it; the period is never inferred from the market or the size of the number (rule 5, U4) | Both conventions are in use, and U4 shows one figure that is right under either | judgment |

## Prior art

RFC 0046 (one currency per document), RFC 0136 (`UNIT-01` and the intake
carrier), UCUM for the idea of a closed unit grammar, without adopting its
vocabulary.
