---
rfc: 0146
title: Order the sensitivity and stochastic refusals, and give three profiles a result schema and a transport
status: draft
author: UWMD maintainers
created: 2026-12-26
affects:
  - protocol-spec
  - core-library
  - conformance-corpus
  - tooling
depends_on:
  - 0004
  - 0005
  - 0007
  - 0015
  - 0115
---

# RFC 0146: Order the sensitivity and stochastic refusals, and give three profiles a result schema and a transport

**Draft.** No normative text, schema or implementation changes with this
document. **[M]** marks a maintainer decision. Summary arithmetic is
RFC 0145; portfolio codes and their order are RFC 0147.

## Open before acceptance

- Reconcile the proposed transport with existing adapter-driven portable coverage.
- Settle unreadable and non-JSON declaration refusals and the unsupported-profile refusal contract.

## Summary

Three optional profiles already have adapter-driven portable checks.
§ II.6a.1 has no production subcommand for them and no normative result
schema; the existing adapter contract does not settle those surfaces. Two refusal tables list codes without an
order, so a declaration with two faults has two correct answers. This draft
writes down the order the published reference applies, names the result
members it already emits as three schemas, and adds three subcommands with
portable cases. No frozen expectation changes.

## Motivation

### Two faults, two answers

Sensitivity declarations use formula `noi_model.net_operating_income /
dcf.exit_cap_rate`. The columns illustrate two possible refusal orders; they are worked
examples, not claims about current host results.

| # | Declaration | Ordering A | Ordering B |
|---|---|---|---|
| S1 | both axes vary `dcf.exit_cap_rate`, 20 values each | `CALC-SENS-004` | `CALC-SENS-003` |
| S2 | row axis of 65 values, column axis of 1 value | `CALC-SENS-003` | `CALC-SENS-002` |
| S6 | row axis of 70 entries, one of them a string | `CALC-SENS-003` | `CALC-SENS-002` |
| S8 | the declaration is `null` | throws, no result | `CALC-SENS-001` |
| T1 | `inputs: []` and `summarize: []` | `CALC-STOCH-005` | `CALC-STOCH-004` |
| T7 | `inputs` is a string | `CALC-STOCH-005` | `CALC-STOCH-003` |
| T6 | the declaration is `null` | throws, no result | `CALC-STOCH-001` |

### One result, three shapes

A 2 × 2 grid whose second row divides by zero (frozen case `02-error-cell`):

| Source | Second row |
|---|---|
| Reference library | `[{ "ok": false, "error": { "code": "CALC-DIV-ZERO", "message": "…" } }, …]` |
| Python | `[{ "error": { "category": "calc", "code": "CALC-DIV-ZERO", "message": "…" } }, …]` |
| Frozen expectation | `[null, null]` with a separate `expected_cell_errors` list |

In the third shape a failed cell and a cell whose value is `null` (a formula
naming an absent path) are the same token. Elsewhere: the reference returns
`calc_id`, `ok` and `sampled: { count, seed, algorithm }`, Python `id`,
`sample_count` and `seed`; the reference library returns a bare array of
portfolio errors and its command wraps it as `{ ok, errors, uninterpreted }`,
Python returns `{ valid, issues, uninterpreted }`.

## Proposed change

### D1. Refusal order

| | Choice A — as published (recommended) | Choice B — table order | Choice C — report every fault |
|---|---|---|---|
| Rule | the first fault in the fixed sequence below | the lowest code number that applies | `errors` array, all faults |
| Makes impossible | — | keeping the reference's answer for S1, S2, S6, T1, T7 | the single `error` member every existing consumer reads |

### D2. Result shape

| | Choice A — the reference's members (recommended) | Choice B — untagged cells | Choice C — bare grid plus error list |
|---|---|---|---|
| Cell | `{ ok: true, value }` or `{ ok: false, error }` | `{ value }` or `{ error }` | value or `null`; errors listed by row and column |
| Makes impossible | — | a one-member test for failure in a typed language without probing keys | telling a failed cell from a `null` value |

### D3. Transport

| | Choice A — three subcommands (recommended) | Choice B — extend `calc` | Choice C — library-only |
|---|---|---|---|
| Rule | `calc-sensitivity`, `calc-stochastic`, `portfolio validate` | `calc` returns a grid or a summary when the declaration has axes or inputs | no CLI; claims stay unverifiable |
| Makes impossible | — | the single `CalcResult` return type of `calc` (§ VIII.7.3) | checking a claim from another language |

### Exact wording

**§ VIII.7.4, after the table.** "When several refusals apply, report the
first in this order. (1) The declaration is not an object: `CALC-SENS-001`.
(2) For `row_axis`, then for `col_axis`: the axis is absent or not an object,
or its `variable` is not a non-empty string, `CALC-SENS-001`; `values` is not
an array or has fewer than two entries, `CALC-SENS-002`; it has more than 64
entries, `CALC-SENS-003`; an entry is not a finite number, `CALC-SENS-002`.
(3) The two `variable` strings are equal as written: `CALC-SENS-004`.
(4) Rows × columns exceeds 256: `CALC-SENS-003`. (5) `round_to` is present
and not an integer in `[0, 12]`: `CALC-SENS-005`. A formula that does not
parse is not a refusal: every cell fails with its own error."

**§ VIII.8.5, after the table.** "When several refusals apply, report the
first in this order. (1) The declaration is not an object, or `seed` is
absent or not an integer: `CALC-STOCH-001`. (2) `samples` is not an integer
in `[2, 100000]`: `CALC-STOCH-002`. (3) `inputs` is not an array or is
empty: `CALC-STOCH-005`. (4) For each input in declared order: it is not an
object or its `variable` is not a non-empty string; its `variable` was
already drawn; its distribution is malformed: `CALC-STOCH-003`.
(5) `summarize` is not an array, is empty, or names an unknown statistic:
`CALC-STOCH-004`. (6) `round_to` is present and not an integer in
`[0, 12]`: `CALC-STOCH-006`."

**§ VIII.7.3, replacing the second paragraph.** "The result conforms to
`sensitivity-result.schema.json`."

| Member | Rule |
|---|---|
| `calc_id` | the declaration's `id`, or `null` when it has none |
| `ok` | `false` only for a refusal, which then carries `error` (a `ProtocolError`, category `calc`) and no other member below |
| `row_axis`, `col_axis` | as declared |
| `grid` | `grid[row][col]` in declared order; each cell exactly `{ "ok": true, "value": number \| string \| boolean \| null }` or `{ "ok": false, "error": { "code", "message" } }` |
| `round_to` | the effective decimal places (§ VIII.5) |
| `failed_cells` | the count of `ok: false` cells |
| `unit` | present when declared |

**§ VIII.8.4, appended.** "The result conforms to
`stochastic-result.schema.json`."

| Member | Rule |
|---|---|
| `calc_id`, `ok`, `error`, `round_to`, `unit` | as for a sensitivity result |
| `summary` | one member per requested statistic, a number or `null` |
| `sampled` | exactly `{ "count", "seed", "algorithm": "pcg-xsl-rr-128-64" }`: the declared `samples`, and the seed as read |
| `failed_samples` | the count of failed draws |
| `samples` | present only when `return_samples` is set |

**Part XV, appended.** "Validation reports `{ ok, errors, uninterpreted }`
(`portfolio-validation.schema.json`): `errors` is the array of
`ProtocolError` (category `portfolio`) in reporting order; `ok` is true when
it is empty; `uninterpreted` is `{ entity_types, edge_types }`, each sorted
by code unit, and both empty when `ok` is false."

**§ II.6a.1, three rows.**

| Invocation | stdout |
|---|---|
| `<bin> calc-sensitivity <file> <declaration.json> --json` | A sensitivity result. |
| `<bin> calc-stochastic <file> <declaration.json> --json` | A stochastic result. |
| `<bin> portfolio validate <sidecar.json> --json` | A portfolio validation result. |

**§ II.6a.2, appended.** "The three profile subcommands are read-only. They
exit `0` when `ok` is true, including a grid with failed cells and a summary
whose draws all failed, and `1` when `ok` is false."

**§ II.6a.5, appended.** "Sensitivity cases require `parse` and
`calc-sensitivity`; stochastic cases `parse` and `calc-stochastic`;
portfolio cases `portfolio-relationships`."

**§ II.6a.4, replace the sentence beginning "The portable cases cover":**

> The portable cases cover checks expressible as one declared operation,
> invoked either through the implementation's CLI or through an
> implementer-supplied adapter that calls its public API. The adapter is a
> small program supplied with the implementation; it exposes the case's
> command/argument and stdout/exit contract to the same portable driver.
> It MUST call the claimed implementation on the unchanged case inputs and
> preserve the operation's selection, typed refusals, findings, values and
> exit meaning. It MUST NOT substitute another implementation, calculate an
> expected answer, repair inputs, omit required findings or change frozen
> expectations. The run MUST identify the implementation and revision, the
> adapter and revision, and whether the evidence is direct CLI or adapted.
> Profile claims, capability skips, `--no-skip`, comparison rules and the
> obligation to satisfy every applicable case remain unchanged. An adapted
> run proves only the declared operation and cases actually exercised; a
> standalone projection or partial inspector is not evidence for a complete
> validation, profile or tier claim. Passing the portable subset still makes
> no claim about omitted checks.

This permits both direct and adapted execution without changing document
validity or what a complete claim must demonstrate. Include one real API
adapter run and refusal, skip and input-immutability controls in the transport
test plan; no adapter implementation is added by this draft.

### Portable cases

```json
{
  "id": "sensitivity__sensitivity__02-error-cell__calc-sensitivity",
  "target": "sensitivity",
  "format_version": "3.0",
  "requires_capabilities": ["parse", "calc-sensitivity"],
  "command": "calc-sensitivity",
  "args": ["deal.uwx.md", "sensitivity.json", "--json"],
  "fixture_dir": "conformance/sensitivity/02-error-cell",
  "expect": { "kind": "json-subset", "file": "expected-result.json", "exit_code": 0 }
}
```

Its baseline, a new file beside the frozen `expected.json`:

```json
{ "ok": true, "failed_cells": 2, "round_to": 2,
  "grid": [[{ "ok": true, "value": 12000000 }, { "ok": true, "value": 13200000 }],
           [{ "ok": false, "error": { "code": "CALC-DIV-ZERO" } },
            { "ok": false, "error": { "code": "CALC-DIV-ZERO" } }]] }
```

A refusal baseline is `{ "ok": false, "error": { "code": "CALC-SENS-004" } }`
with `exit_code: 1`; a stochastic baseline names `summary` and `sampled`; a
portfolio baseline is `{ "ok": false, "errors": [{ "code": "PORT-009" }] }`.
Arrays compare by length (§ II.6a.3), so a portfolio baseline pins the
number and order of errors; messages and pointers are not named.

## Reproducible coverage boundary

The portable runner already has adapter-driven cases for all three profiles;
see `conformance/runner/cases/`, `reference-adapter.mjs`, `test_adapter.py`
and `test_faulty_implementations.py`. Those adapters expose a reference-shaped
test contract. The transport and production result shapes proposed here are
separate decisions. S1–S8 and T1–T7 remain worked refusal-order examples,
not assertions that every current implementation gives the table’s answer.

## Scope of the proposal

Prelaunch 4.x; no compatibility layer. No document or declaration that is
answered today gets a different answer from the reference. Two inputs that
make the reference throw (S8, T6) become ordinary refusals. No frozen
expectation is edited: portable baselines are new files. The reference
manifest's claims are unchanged; whether the Python implementation claims
`sensitivity` is a separate decision once these cases exist.

## Conformance impact

Three schemas under `spec/schemas/`. Adapt the existing portable cases for the five
sensitivity, six stochastic and seven portfolio fixtures, plus S1, S2, S6,
S8, T1, T6 and T7. `ConformanceTarget` already lists the three targets.

## Reference implementation

Follow-up. **Reference:** the "not an object" step; `calc_id: null` instead
of an omitted member; two CLI subcommands; `uwmd portfolio validate` is
unchanged. **Python:** the two orders; member names and tagged cells;
`{ ok, errors }`; subcommand names. **Files:** `spec/UW_PROTOCOL.md`
§§ II.6a.1, II.6a.2, II.6a.4, II.6a.5, VIII.7.3, VIII.7.4, VIII.8.4, VIII.8.5, XV;
three schemas; `protocol.ts`; `calc/sensitivity.ts`, `calc/stochastic.ts`;
the CLI; the portable case generator. **Test plan:** the probes above in
both hosts through the portable runner.

## Alternatives considered

In the three tables. Carrying a grid in `CalcResult.value` stays excluded by
§ VIII.7.3.

## Unresolved questions

- **[M]** Subcommand names: `calc-sensitivity` and `calc-stochastic` follow
  the capability flags; the independent implementation used `sensitivity`
  and `stochastic`.
- **[M]** A declaration or sidecar file that cannot be read or is not JSON
  has no registered code. Exit `1` with which code, or exit `2`?
- **[M]** §§ VIII.7.5 and VIII.8.5 require "a typed refusal" from a host
  that does not claim the profile and name no code for it.
- **[M]** `ProtocolError.pointer` is spelled `row_axis.values` and
  `entities[0]` by the reference and `/entities/0` by the independent
  implementation. This draft leaves pointers out of baselines; a pointer
  grammar is a separate subject.
- **[M]** Whether `portfolio edges` also joins § II.6a.1.

## Prior art

RFC 0004 (conformance CLI), RFC 0115 (one subcommand and one flag per
Verifier obligation, section reports and `{ error }` refusals), RFC 0007,
RFC 0005, RFC 0015.
