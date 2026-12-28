---
rfc: 0141
title: Carry assessment computed and stated values as exact decimal strings
status: draft
author: UWMD maintainers
created: 2026-12-26
affects:
  - protocol-spec
  - core-library
  - conformance-corpus
  - tooling
depends_on:
  - 0135
  - 0136
  - 0137
---

# RFC 0141: Carry assessment computed and stated values as exact decimal strings

**Draft.** Design proposal for issue #672, which RFC 0137 and RFC 0138 leave
open. No normative text, schema or implementation changes with this document.
**[M]** marks a maintainer decision, **[P]** a question of underwriting
practice.

## Open before acceptance

- Decide reporting scale versus comparison scale and the aggregate-coverage stated value.
- Explicitly settle the related capital-stack and receipt scope.

## Summary

In a record assessment (Protocol § III.6), make each check's `computed` and
`stated` a decimal-core-1 fixed-notation string instead of a JSON number, and
add the scale at which the two were compared. The verdict and its evidence
then use one representation, identical in every host.

## Motivation

`spec/diagnostics/assessment.schema.json` types a check's `computed` and
`stated` as `number`. The same check's `CHK-01` diagnostic already carries
`expected` and `actual` as exact strings, and Protocol § VIII.5 says of a
calculation result "Do not certify a lossy projection." RFC 0137 records the
gap: "assessment `computed` and `stated` remain numbers in this RFC. They are
not record evidence and MUST NOT be used to reconstruct scale."

Both reference hosts hold the exact decimal and then convert it to a binary
float for these two fields. Consequences illustrated by the worked examples below:

- The same value is spelled differently: `1717458` from one host and
  `1717458.0` from the other; `100000000000000000000` and `1e+20`; a stated
  `-0.00` is `0` and `-0.0`.
- A value above 2^53 is wrong in both: 9007199254740993.07 becomes
  9007199254740994.
- The stated scale is lost, so a reader cannot tell `1.4` (too few decimals
  for the metric, `REQ-06`) from `1.40`.

## Proposed change

| | Choice A — keep numbers | Choice B — strings only (recommended) | Choice C — string plus numeric projection |
|---|---|---|---|
| Shape | `"computed": 1717458` | `"computed": "1717458.00"` | `"computed": "1717458.00", "computed_number": 1717458` |
| Makes impossible | byte-equal assessments across hosts; values beyond 2^53; scale; a digest over the assessment | arithmetic on the field without parsing; tools that require a JSON number | one authority: the projection can disagree with the string, and a consumer that reads only the projection inherits every defect of A |

### Choice B in full

Assessment check object (`assessment.schema.json`, check item):

```json
{
  "check": "dscr_ncf",
  "path": "/debt_structure/content/sizing_metrics/dscr_ncf/0/value",
  "state": "verified",
  "computed": "1.1250",
  "stated": "1.13",
  "compared_at": 2,
  "diagnostics": []
}
```

| Member | Type and rule |
|---|---|
| `computed` | Optional string matching `^-?(0\|[1-9][0-9]*)([.][0-9]+)?$`. The recomputed value in fixed notation at the check's reporting scale (`round_to`; currency minor units for `$`). Negative zero is written without a sign. Never an exponent. |
| `stated` | Optional string, same grammar. The source token's value with its own scale retained and any exponent expanded: `1.400e1` is `"14.00"`, `1e21` is `"1000000000000000000000"`, `-0.00` is `"0.00"`. |
| `compared_at` | Optional integer in `[0, 18]`: the scale `d` of Protocol § VIII.5.1 at which the comparison was made. Present exactly when a comparison was reached (`verified` or `failed`). |

Rules:

1. `computed` and `stated` MUST NOT be JSON numbers. A host MUST NOT produce
   either string from a binary float; it formats the exact decimal it already
   holds.
2. The comparison is unchanged: both sides are taken to scale `d` from their
   unrounded values. `compared_at` reports `d`; it adds no tolerance.
3. A verdict MUST NOT be re-derived by rounding the `computed` string to
   `compared_at`. `computed` is already rounded once and a second rounding can
   differ (example A2, last row).
4. `CHK-01` `expected` and `actual` keep their meaning and stay strings.
5. A token outside the decimal-core-1 limits gives `NUM-03` and neither
   string. A zero denominator gives `NUM-01`, `stated` only. A stated scale
   below the metric's minimum gives `REQ-06` with both strings and no
   `compared_at`.
6. Receipt result slots are out of scope and keep their schema.

### Worked documents

Figures by hand. Currency USD (2 decimals); `x` reports 4 decimals with a
minimum of 2 stated; `%` reports 6 with a minimum of 2.

**A1 — ordinary.**

| Check | Arithmetic | `computed` | `stated` | `compared_at` | State |
|---|---|---|---|---|---|
| annual debt service | 1,428,000 + 289,458 = 1,717,458 | `"1717458.00"` | `"1717458"` | 0 | verified |
| coverage | 1,400,000 ÷ 1,000,000 = 1.4 | `"1.4000"` | `"1.40"` | 2 | verified |
| coverage | 1,350,000 ÷ 1,200,000 = 1.125 → 1.13 at 2 | `"1.1250"` | `"1.13"` | 2 | verified |
| share | 1 ÷ 3 = 0.3333… | `"0.333333"` | `"0.3333"` | 4 | verified |

**A2 — edge: representation.**

| Check | Arithmetic | `computed` | `stated` | State |
|---|---|---|---|---|
| above 2^53 | 9,007,199,254,740,993 + 0.07 | `"9007199254740993.07"` | `"9007199254740993.07"` | verified |
| tenth plus fifth | 0.1 + 0.2 = 0.3 exactly | `"0.30"` | `"0.30"` | verified |
| exponent token | 14 ÷ 1; stated `1.400e1` | `"14.0000"` | `"14.00"` | verified |
| negative zero | 5 + (−5) = 0; stated `-0.00` | `"0.00"` | `"0.00"` | verified |
| 10^21 | stated `1e21` | `"1000000000000000000000.00"` | `"1000000000000000000000"` | verified |
| 10^20 | stated `1e20` | `"100000000000000000000.00"` | `"100000000000000000000"` | verified |
| half cent | −0.005 → −0.01, half away from zero | `"-0.01"` | `"-0.01"` | verified |
| double rounding | 1,124,950 ÷ 1,000,000 = 1.12495; at 4 → 1.1250; at 2 → 1.12 | `"1.1250"` | `"1.12"` | verified |

In the last row, rounding the reported `"1.1250"` again to 2 decimals would
give 1.13 and a false failure.

**A3 — must fail or be refused.**

| Check | Input | Result |
|---|---|---|
| debt service | 1,428,000 + 289,458 stated as `1717458.38` | `failed`, `CHK-01`, `"1717458.00"` vs `"1717458.38"`, `compared_at` 2 |
| too few decimals | 1.4 stated for an `x` metric | `unverifiable`, `REQ-06`, both strings, no `compared_at` |
| zero denominator | 1,400,000 ÷ 0 | `unverifiable`, `NUM-01`, no `computed` |
| 39 digits | a stated token of 39 significant digits | `unverifiable`, `NUM-03`, neither string |
| exponent | a line `1e-400` | `unverifiable`, `NUM-03`, neither string |

### Rationale from the worked documents

The double-rounding example prevents a reader from inferring a verdict
solely from two reported strings when reporting and comparison scales differ.
The proposed `compared_at` member makes that distinction explicit. Exact
coefficient-and-scale arithmetic preserves trailing zeros and avoids using
binary floating-point serialization to define the reported decimal string.

## Scope of the proposal

Prelaunch 4.x; no compatibility layer and no dual-typed period. The
assessment schema, `claim-checks.ts`, the coverage and metric verification
paths, the Python mirrors, and every stored assessment expectation change
together. Reader tier is unaffected; Verifier tier output changes type. The
capital-stack sizing result, which has its own `stated` / `recomputed`
numbers, is a separate surface.

## Conformance impact

Every expected assessment that carries `computed` or `stated` moves, notably
`conformance/vectors/verdicts/` and `conformance/vectors/coverage/`. New
vectors: A1–A3 row for row, with the requirement that both hosts emit the
same bytes for the check objects.

## Reference implementation

Follow-up. **Files affected:** `packages/uwmd-verify/src/claim-checks.ts`,
`coverage-checks.ts`, `metric-verification.ts`, `assessment.ts`,
`spec/diagnostics/assessment.schema.json`; Python `uwmd_claims.py`,
`uwmd_coverage.py`, `uwmd_metrics.py`; CLI and editor displays that format
the two fields. **API surface:** `AssessmentCheck.computed` and `.stated`
become `string`; `compared_at?: number` is added. **Test plan:** the vectors
above; a parity test over the serialized assessment of every example record.

## Alternatives considered

Choices A and C are in the table. A further option, a number plus a separate
`scale` integer, repairs scale but not magnitude or spelling.

## Unresolved questions

- **[M]** Whether `computed` is reported at `round_to` (drafted) or at
  `compared_at`. The first keeps the most information; the second makes the
  two strings directly comparable and removes rule 3.
- **[M]** Whether `compared_at` is wanted at all, or the comparison scale
  stays implicit in the dictionary.
- **[M]** Whether the capital-stack sizing result and the coverage receipt
  outputs that copy `computed` follow in the same change.
- **[M]** Whether the two hosts' differing `stated` on aggregate coverage
  checks (one reports the unrounded sum, the other the rounded one; read from
  source, not run) is settled here: with strings the difference becomes a
  visible byte difference.
- **[P]** None. This is a representation question; no financial convention
  changes.

## Prior art

RFC 0135 (decimal-core-1 tokens and limits), RFC 0137 (numeric leaves as
plain strings on the wire), RFC 8785 for why number spelling needs a
canonical form at all.
