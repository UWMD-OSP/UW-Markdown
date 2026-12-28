---
rfc: 0144
title: State class-specific reserves as typed components of the reserve line
status: draft
author: UWMD maintainers
created: 2026-12-26
affects:
  - format-spec
  - protocol-spec
  - core-library
  - conformance-corpus
  - tooling
depends_on:
  - 0080
  - 0092
  - 0138
---

# RFC 0144: State class-specific reserves as typed components of the reserve line

**Draft.** Design proposal for issue #682. No normative text, schema or
implementation changes with this document. **[M]** marks a maintainer
decision. Underwriting practice choices remain proposals; their rationale and public
sources appear under "Proposed practice choices".

## Open before acceptance

- Confirm universal placement and net-cash-flow requirements and assign the structural diagnostic.
- Decide historical-statement scope before accepting the full contract.

## Summary

Give a class-specific reserve such as a hotel FF&E reserve one declared home:
a typed component under `noi_model.expenses.replacement_reserves`, whose
components sum to that line's `value`. The line stays the single reserve
amount that the income reconciliation reads, and the bare class scalar beside
it is refused.

## Motivation

Format § 4.5 (the annual income reconciliation of RFC 0138) says: "Exclude
class reserves (`ffe_reserve` or `replacement_reserve`) from B and report
them once in R", where R is `expenses.replacement_reserves.value`. That is
the only place either name is defined, and it is prose:

- No schema declares `noi_model.expenses.ffe_reserve`, and the reference
  verifier never reads it; it reads only `replacement_reserves.value`. A
  record with the scalar and no R cannot have its cash flow reconstructed,
  and a record with both can count the reserve twice without a finding.
- The starter workbook layout does treat `ffe_reserve` and
  `replacement_reserve` as the reserve row, so the two toolkits disagree
  about the same field.
- The hotel example states `"ffe_reserve": 276000` inside total operating
  expenses with no `replacement_reserves`, no `operating_ex_reserves` and no
  `reserves_placement`; the senior and student examples carry a scalar
  `replacement_reserve` the same way.
- The conformance vector `coverage-hotel-composition` puts
  `"ffe_reserve":50000` in a record and expects the coverage ratio to verify
  unchanged: it pins that the scalar is ignored.

## Proposed change

| | Choice A — typed components of the one line (recommended) | Choice B — class scalar is the home, mapped to R | Choice C — keep prose only |
|---|---|---|---|
| Shape | `replacement_reserves: {value, components: [{kind, value}]}` | `expenses.ffe_reserve: 276000`, read as R when R is absent | as today |
| Makes impossible | a class reserve stated outside the line; a reserve kind outside the vocabulary | two reserves on one property (a hotel with FF&E and a structural reserve); telling "R absent" from "R is the scalar"; one rule for mixed-use | detecting a double count or an omission; agreement between the verifier and the workbook |

### Choice A in full

**Shape** (Format § 4.5, `section-noi-model.schema.json`):

```json
"conventions": { "reserves_placement": "below-noi" },
"noi_model": {
  "expenses": {
    "operating_ex_reserves": 4662400,
    "replacement_reserves": {
      "value": 276000,
      "components": [
        { "kind": "ffe_reserve", "value": 276000,
          "percent_of_revenue": 0.04, "revenue_base": 6900000 }
      ]
    },
    "ti_lc": { "value": 0 },
    "recurring_capital_expenditures": { "value": 0 },
    "total_operating_expenses": 4662400
  },
  "net_operating_income": 2237600,
  "net_cash_flow": 1961600
}
```

| Member | Type and rule |
|---|---|
| `replacement_reserves.components` | Optional. When present, a nonempty array of closed objects. |
| `components[].kind` | Closed vocabulary: `ffe_reserve`, `replacement_reserve`. Each kind at most once. |
| `components[].value` | Finite number ≥ 0, an annual amount in the document currency. Zero is a stated zero. |
| `components[].percent_of_revenue` | Optional fraction in [0, 1]: the rate the amount was set at. |
| `components[].revenue_base` | Optional number > 0: the revenue the rate applies to. Admitted only beside `percent_of_revenue`. |

**Rules.**

1. The sum of `components[].value` MUST equal `replacement_reserves.value`
   at the currency quantum. A difference is a failed claim at
   `replacement_reserves.value`.
2. `replacement_reserves.value` remains the only reserve amount the § 4.5
   reconciliation reads. Components never enter it a second time and never
   replace it; placement (`above-noi` or `below-noi`) applies to the line.
3. A member named `ffe_reserve` or `replacement_reserve` directly under
   `noi_model.expenses` is refused, with or without the line beside it.
4. Components are stated, never derived: no percentage of revenue, per-key
   or per-unit amount is applied.
5. `components` absent means the line is not broken down; nothing is
   inferred from the asset class.
6. **The record states the placement.** A record with a reserve line states
   `conventions.reserves_placement`. No class has a default: a hotel's FF&E
   reserve is customarily shown below NOI, and a record that shows it above
   says so.
7. **Cash flow after the reserve is shown either way.** A record with a
   reserve line states `noi_model.net_cash_flow`. Above NOI it equals NOI
   less the other below-the-line items; below NOI it is NOI less the reserve
   and those items. A reader then has the figure after the reserve whichever
   placement the record chose (F1 and F3: 1,961,600 both ways).
8. **The amount governs; a percent is a checkable note.** When a component
   states both `percent_of_revenue` and `revenue_base`, their product at the
   currency quantum MUST equal the component's `value`; a difference is a
   failed claim at `percent_of_revenue`. A percent with no base is not
   checked. In every case the reconciliation reads `value`, and nothing is
   derived from the percent.
9. **A reserve funded once at closing is a use of funds.** A property
   improvement reserve set aside at closing is stated in `sources_uses.uses`
   and is not a component; the kind vocabulary has no name for it.

Rule 3, the component grammar and the requirements of rules 6 and 7 need
one structural code, written `RES-01` below. **[M]**

### Worked documents

Figures by hand. Effective gross income 6,900,000; operating expenses before
reserves 4,662,400; no tenant-improvement or recurring capital line.

| Doc | Placement and reserve | Arithmetic | Expected |
|---|---|---|---|
| F1 ordinary | hotel, below NOI; FF&E 276,000 stated as 4% of 6,900,000 | 0.04 × 6,900,000 = 276,000; O = 4,662,400; NOI = 6,900,000 − 4,662,400 = 2,237,600; cash flow = 2,237,600 − 276,000 = 1,961,600 | verified |
| F2 ordinary | below NOI; FF&E 276,000 + replacement 50,000 = 326,000 | O = 4,662,400; NOI = 2,237,600; cash flow = 2,237,600 − 326,000 = 1,911,600 | verified |
| F3 edge | the F1 hotel stating above NOI | O = 4,662,400 + 276,000 = 4,938,400; NOI = 6,900,000 − 4,938,400 = 1,961,600; cash flow 1,961,600, the same as F1 | verified |
| F4 edge | above NOI; FF&E 0.30 and replacement 0 | sum 0.30; O = 4,662,400.30; NOI = 2,237,599.70 | verified |
| F5 edge | below NOI; line 276,000 with no components | as F1 without the sum and percent claims | verified |
| F6 refused | scalar `ffe_reserve: 276000` beside the line | — | `RES-01` |
| F7 refused | scalar `ffe_reserve: 276000` alone, no line (today's hotel example shape) | — | `RES-01` |
| F8 refused | `ffe_reserve` twice; kind `pip_reserve` for a closing reserve; a value of −1 | — | `RES-01` at each |
| F9 failed | below NOI; components 276,000, line 300,000, the other stated figures as F1 | sum 276,000 ≠ 300,000; with the line, cash flow = 2,237,600 − 300,000 = 1,937,600 against stated 1,961,600 | failed at the line and at the cash flow |
| F10 failed | F1 stating 5% | 0.05 × 6,900,000 = 345,000 ≠ 276,000 | failed at the percent; O, NOI and cash flow verify on the amount |
| F11 edge | F1 stating 5% and no revenue base | nothing to multiply | verified; the percent is not checked |
| F12 refused | a line with no `reserves_placement` and no `net_cash_flow`; a `revenue_base` with no percent | — | `RES-01` at each |

### Rationale from the worked documents

F1 and F3 distinguish reserve placement from cash flow after reserves. F9
locates a component-sum disagreement at the reserve line; downstream totals
read the stated line. F7 shows why the proposal affects scalar reserve lines
as well as new component arrays. These examples explain the proposed scope;
they do not approve universal placement or cash-flow requirements.

## Scope of the proposal

Prelaunch 4.x; no compatibility layer. Reader tier admits `components`;
Verifier tier checks the sum and refuses the scalar. Format § 4.5, the NOI
section schema, both hosts' coverage reconstruction, the workbook layout
(which must read the line, not the scalar) and the hospitality, senior and
student starter packs change together.

## Conformance impact

Existing material that moves, to be changed with the implementation and not
by this document:

- `conformance/vectors/coverage/cases.json`, case
  `coverage-hotel-composition`: its record states the bare scalar and would
  be refused.
- The hotel, senior-living and student-housing examples under `examples/`,
  and every derived copy of them.

- Any record that states a reserve line without `reserves_placement` or
  `net_cash_flow` (rules 6 and 7).

New cases: F1–F12 row for row under `conformance/vectors/coverage/`.

## Reference implementation

Follow-up. **Files affected:** `spec/schemas/section-noi-model.schema.json`,
`packages/uwmd-verify/src/coverage-checks.ts` and `validator.ts`, Python
`uwmd_coverage.py`, `packages/uwmd-excel/src/layout.ts` and
`hospitality.ts`, the three class packs and examples. **API surface:** none.
**Test plan:** the table above in both hosts; workbook parity for a
two-component reserve under both placements.

## Alternatives considered

Choices B and C are in the table. A fourth, a generic free-text `label` on
each component instead of a closed `kind`, was rejected for the reason RFC
0056 closed the escrow names: two producers would spell the same reserve
differently.

## Unresolved questions

- **[M]** The code for rule 3 and the component grammar; whether it is a new
  code or `COVERAGE-001`.
- **[M]** The kind vocabulary beyond the two existing names, and whether a
  kind is admitted only for certain asset classes. Drafted: no class
  restriction.
- **[M]** Whether the historical `operating_statement.expenses` reserve line
  takes the same components.
- **[M]** The names `percent_of_revenue` and `revenue_base`, and whether the
  base is a stated amount (drafted) or a path to a stated revenue line.
- **[M]** Whether rules 6 and 7 apply to every record with a reserve line
  (drafted) or only to one that states components.

## Proposed practice choices

Proposed choices and their rationale follow. None is an accepted ruling.

| Question | Proposed choice | Reason | Source |
|---|---|---|---|
| Placement of a hotel FF&E reserve | Below NOI by custom; the record states its placement and the class has no default (rule 6, F1, F3) | The hotel accounting standard shows the reserve after operating profit; lenders differ, so the record says | [14] |
| Cash flow after the reserve | Shown under either placement (rule 7) | Investor reporting carries both a figure before and a figure after reserves | [15] |
| A property improvement reserve funded at closing | A use of funds, not a recurring reserve (rule 9, F8) | It is paid once from the capital raised, not each year from income | judgment |
| A reserve stated as a percent of revenue | Checkable only when the percent and the revenue base are both stated; the amount governs and nothing is derived from the percent (rule 8, F10, F11) | A percent with no base cannot be checked, and a derived amount would be arithmetic the record never stated | judgment |

## Sources

- [14] Uniform System of Accounts for the Lodging Industry, 12th edition,
  frequently asked questions, <https://www.hftp.org>
- [15] CRE Finance Council, Investor Reporting Package, version 8.5.

## Prior art

RFC 0138 (one reserve amount, deducted once according to placement), RFC
0056 (closed escrow names), RFC 0080 (every official class is a builtin on
both sides, so a class field needs a declared home).
