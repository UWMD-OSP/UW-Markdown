---
rfc: 0136
title: Separate screening readiness from claim verdicts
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

# RFC 0136: Separate screening readiness from claim verdicts

**Accepted in this PR.** Milestone 1, core specification and arithmetic. Baseline: `main` at `6a5f86f2`.

## Summary

A screening record can be valid and ready without a loan or a waterfall. A coverage claim in that same record cannot pass without its inputs. Define independent answers for structure, readiness, inventory and each requested check, with a stable diagnostic contract for tools.

## Motivation

An importer should not invent debt to clear a checklist. An agent needs to distinguish “ask for a schedule” from “correct the rent unit” and “leave this all-equity case alone.” An analyst can then send an early bid without implying that a lender has verified it.

Format §5.1 and `packages/uwmd-verify/src/protocol.ts` (`STAGE_REQUIREMENTS`) list debt and validation at screening. `packages/uwmd-verify/src/validator.ts` emits informational `DQ-06` for missing stage sections, not a general parse failure. `packages/uwmd-verify/src/metric-verification.ts` already distinguishes verified, failed and unverifiable statements. Protocol §III.6a registers code families. Extend these mechanisms instead of translating every warning into failure.

## Proposed change

### Three separate questions before doing any arithmetic

1. **Is this a record?** Under Format §§2.1–2.2, §5.1 and Protocol §§II.1–3, a Reader MUST check the declared rule sets, required identity and metadata, syntax, types, units, references and constraints of supplied content. Missing optional sections are legal. A malformed present loan is not optional data to skip. Set `valid:false` for structural errors. If admission fails, return diagnostics and `ready:null`, no invented inventory or claim results. An unsupported rule set gives `valid:null`, not a claimed validation under a different version.
2. **Is the requested stage ready?** Make Format §5.1 the sole cumulative authority. Require a stated `property` (non-null business leaf), address and class. Today `protocol.ts:641–643` and `validator.ts:81–90,3694–3710` look inside the block. Accept `frontmatter.property_address` and `frontmatter.asset_class` when respective `property.address` and `property.asset_class` are absent; require agreement if both supplied (structural `CHK-02` on conflict; `valid:false`, `ready:null`; do not choose a class for dependent checks). Use resolved class for overlays and `stageOneOfFor` (`protocol.ts:1414–1423`): require applicable size or `valuation.purchase_price`; also accept `frontmatter.quick_metrics.purchase_price` as screening/scope evidence absent valuation, never replacing valuation for later reconciliation. Retain class overlays. Screening adds no base sections. Term sheet adds rent roll, borrower/sponsor principals and debt structure; exempt debt at every stage for explicit `all_equity`, including closing final terms. Keep later increments otherwise. Remove `validation` and `preliminary_sizing` from **every** stage. Synchronize headers §§4.0, 4.2, 4.17, 4.18 (optional), 4.3, 4.7, 4.12 (term sheet subject to exemptions), 4.9, 4.16 (credit approval), 4.13 (closing). Generate headers and `STAGE_REQUIREMENTS` from one table.

   Without declared stage or caller target return `ready:null`. Return target and origin; report declared gaps even if testing another stage. Emit readiness `DQ-04` for field gaps and `DQ-06` for sections once at earliest unmet stage. Missing readiness evidence gives `ready:false`, not structural failure.
3. **What was supplied?** Enumerate profile sections and requested or authored claims by current variant, scenario and period. Inventory is `present` or `not_present`. An empty scaffold has `present` syntax but `stated:false`; history alone is `not_present`. Each entry carries its canonical Envelope pointer (below). Omitted optional claims need no manufactured verification pass. Reuse RFC 0092 inventory, single-home classification and equality rules (Format lines 4943–4951, bounded pro-forma contract): resolve `{section,variant,pointer}` to current Envelope paths before deduplication. Preserve every origin and conflict; do not count a native target twice or extend L1 procedures by inference.

### One result per subject and check

Use this decision order after admission. A claim includes a non-null stated value or an explicit request to compute/check; a nullable placeholder alone asserts no number.

| State | Deciding condition | Consumer action |
|---|---|---|
| `failed` | An authored claim contradicts an explicit exclusion, or complete evidence disproves an enforceable constraint | Show conflict, never overwrite |
| `not_applicable` | A registered predicate proves exclusion and no statement contradicts it | Show predicate and evidence |
| `not_present` | No assertion or computation request and no proven exclusion | Inventory only |
| `unverifiable` | In scope, but no sound comparison or computation is possible | Return reasons and requirements |
| `verified` | A defined comparison with sufficient evidence passed | Name exactly what matched |

A request to compute without a statement returns a separate `computed` value when possible; comparison remains `not_present`. A requested comparison lacking its target is `unverifiable` (`REQ-02`), unless a proven exclusion takes precedence. Contradictions are evaluated first, then exclusions, then absence. Only a successful comparison of an actual statement is `verified`. Never mark successful calculation alone verified. Add optional frontmatter `financing_scope: all_equity | financed` and `distribution_scope: single_owner | waterfall`. Only `all_equity` excludes loan coverage; only `single_owner` excludes a partner waterfall. No inference from absence or zero. A contradictory stated loan or partner distribution fails the corresponding scope check. A bad type remains a structural error, not a numeric disagreement.

Evaluate `CHK-02` on active evidence only. Superseded debt, a bare zero `loan_amount` and empty scaffolds prove neither financing nor conflict. Positive debt, nonzero contractual debt payments or stated debt ratios conflict with `all_equity`. Actual partner allocations or a stated partner waterfall conflict with `single_owner`; hard preferred equity alone is not a GP/LP waterfall. A mandatory preferred claim is not itself a loan. Never treat a zero placeholder as proof of a funded loan.

Evaluate unaffected claims even when another dependency is blocked. Report local comparison separately from upstream results. For the requested assurance scope, `failed` dominates `unverifiable`, then `verified` only if at least one applicable comparison ran and every required comparison passed. With no comparisons, report `not_applicable` only if all subjects are explicitly excluded, otherwise `not_present`. Never combine structural, arithmetic, signature or source confirmation into a single success bit.

### Registry and wire shape

`assessRecord(record,{stage,requests,intake}) → RecordAssessment` replaces the two public report contracts prelaunch. Run `validateUWFile` and `verifyStatedMetrics` as internal passes. Preserve validation issues, deal flags, skip evidence, readiness by stage, inventory, computations and comparisons in one report. CLI, MCP, SDK and receipts consume it; retire dotted `field` as a wire address, not a second diagnostic system.

Publish `spec/diagnostics/registry.json` and a closed result schema. For each code require `code`, `domain`, `capability`, `severity`, `reason`, `action`, `params_schema`, `since` and optional `retired_in`. Register existing codes by capability and full code before adding these families. An entry fixes one meaning and typed parameters; append new codes, tombstone retired ones, never recycle or branch on translated text. New meanings require a new code. A consumer MUST preserve an unknown diagnostic and stop automated disposition for its subject.

Example result fragment for a requested scheduled-service reconciliation without rows:

```json
{
  "registry_version":"1.0",
  "valid":true,"ready":true,"stage":"screening","origin":"declared",
  "inventory":[{"path":"/sections/debt_structure","state":"present","stated":true}],
  "checks":[{
    "check":"scheduled_total","path":"/sections/debt_structure/content/annual_debt_service",
    "state":"unverifiable","diagnostics":[{
      "code":"REQ-02","domain":"arithmetic","severity":"info",
      "reason":"missing_input","action":"request_input",
      "path":"/sections/debt_structure/content/scheduled_service",
      "params":{"expected_type":"array","unit":"USD"},
      "message":"Supply the senior payment schedule in USD."
    }]
  }]
}
```

### Canonical address grammar

Use RFC 6901 on the logical Envelope, never carrier wrappers. Root is the empty string. `/frontmatter/<key>`, `/sections/<id>/content/<field>` for a direct block, `/sections/<id>/<variant>/content/<field>` for a map even with one key. Take the actual shape, not cardinality. `annotation` and `prose` are block siblings of `content`; forbid decoded variant names `annotation`, `content`, `prose` in source, schemas and all carriers. No separate variant override. Follow actual extension wrappers and history arrays. Escape `~` as `~0` and `/` as `~1`; decode once. Array indexes are `0` or `[1-9][0-9]*`, in range; no append marker or implicit variant. Keep object keys literal. Reject malformed escapes.

Paths are RFC 6901 pointers; use the nearest missing ancestor, not fictional array positions. Diagnostics for blocked checks MUST include actionable requirements as `action`, `path`, `params`. Add optional `period`, `related_paths`, `expected`, `actual` and half-open UTF-8 `span` where known. Sort by subject pointer, check, diagnostic path, code, period and canonical parameters in UTF-8 order. Deduplicate identical tuples, not distinct periods. Messages are nonnormative. Never include whole source rows in diagnostics.

| Codes in order | Reasons in order | Action |
|---|---|---|
| `REQ-01`, `REQ-02`, `REQ-03` | missing_convention, missing_input, null_input | request_input |
| `REQ-04`, `REQ-05`, `REQ-06` | ambiguous_binding, unsupported_rule, missing_precision | resolve_binding, install_rule, recover_source respectively |
| `CHK-01`, `CHK-02`, `CHK-03` | mismatch, scope_conflict, retired_metric | review_conflict |
| `UNIT-01` | wrong_unit | correct_unit |
| `NUM-01`, `NUM-02`, `NUM-03` | zero_denominator, invalid_domain, resource_limit | review_inputs |
| `PATCH-01`, `PATCH-02`, `PATCH-03` | stale_base, ambiguous_target, unsafe_edit | reload, resolve_binding, review_edit respectively |

All new params objects are closed. Required by code in table order (unmarked fields nonempty strings, `[]` nonempty string arrays; paths RFC 6901):

- REQ: `{allowed[]}`, `{expected_type,unit?}`, `{expected_type}`, `{candidate_paths[]}`, `{rule}`, `{precision_source}`. Return rule references only; never auto-fetch.
- CHK: `{expected,actual,unit?}` (exact numeric strings; omit unit for labels), `{conflicting_path}`, `{metric}`.
- UNIT: `{expected_unit,actual_unit}`. Compare registered target unit with `assessRecord` option `intake[]` entries `{path,unit}` or RFC 0137 `ops[].unit` at the target path. Reject conflicting declarations. No actual unit can be read from a bare rent number. Require a carrier before claiming unit verification.
- NUM: `{denominator_path}`, `{constraint}`, `{resource,limit}`. Constraint enum: `decimal_grammar | calendar_date | interval_order | end_of_month_anchor | round_scale | nonnegative | positive_denominator`. `interval_order` includes overlapping accruals. Negative denominators, supplied or derived, use `positive_denominator`, not CHK-01. Resource: `token_bytes | exponent_magnitude | coefficient_digits | scale | intermediate_digits | output_digits`; limit positive integer per RFC 0135.
- PATCH: `{base,current}`, `{candidate_paths}` (array of pointers, possibly empty), `{constraint}` from `policy | precondition | mapping | overlap | validation | unsupported_target`.

REQ and NUM-01 are arithmetic info; NUM-03 arithmetic error (only independent structural admission failures prevent a valid record). CHK-01 is an arithmetic error. Register CHK-02 by capability: identity conflicts are structural errors; financing/distribution conflicts are arithmetic errors. CHK-03 and UNIT-01 are structural errors. NUM-02 is structural for invalid source fields and arithmetic for check-local domain errors; PATCH errors refuse the transaction. Unit mismatch on a proposed patch rejects the proposal, not the original. Receipt `policy.validation.warnings` counts validation warnings only, never REQ or NUM, deal flags or editor diagnostics. Unsupported asserted extensions produce `REQ-05`.

### Worked examples and edge cases

A multifamily screen supplies valid identity, a stated property, address, asset class and $10 million purchase price in valuation. No debt, no waterfall: both sections `not_present`, ready true. Add `quick_metrics` scalars `dscr_ncf: 1.35` and `dscr_ncf_dscr_debt_service: actual` with `conventions.reserves_placement: below-noi` with no loan: `REQ-02` at `/sections/debt_structure` plus any independent missing income requirements. Add complete $1.35 million NCF and $1 million service evidence per RFC 0138: verified. Change only the claim to 1.40: `CHK-01`, expected 1.35, actual 1.40. Structure remains valid.

| Edge case | Outcome |
|---|---|
| All-equity, no claim, coverage requested | `not_applicable`, cite financing scope |
| All-equity with claimed 1.40× | `failed`, `CHK-02` |
| Required loan contains only `_meta` | Not ready at term sheet |
| Nullable service versus zero total | `REQ-03` versus `NUM-01` |
| Import maps USD/month to `base_rent_annual` | `UNIT-01` with expected USD/year and actual USD/month when unit supplied; never infer from magnitude |
| Missing rule and failed NOI | Keep both; scope fails |

## Compatibility analysis

Change Reader inventory and Verifier output together in prelaunch 4.x. Optional profiles add requirements without rewriting base readiness. No compatibility adapter. 5.0 is launch only.

## Conformance impact

Revise `conformance/documents/fixtures/01-minimal-screening.uwx.md` and `conformance/documents/expected/01-minimal-screening.validation.json`. Retain overlay gaps in `11-data-center-screening-gap.uwx.md` and `12-mhc-screening-gap.uwx.md` in that fixtures directory. Add `conformance/vectors/verdicts/` for each transition, escaped pointers, unknown codes, mixed results and reordered messages. Fail registry checks on duplicate IDs, unregistered emissions or changed parameter meaning. Pin `scope:true` and `screening:true` on the updated minimal fixture. Exercise exempt final terms, zero, supersession, preferred-only capital, single-key maps, forbidden names, escaped keys, duplicate origins, unknown units and unchanged receipt warning counts.

## Reference implementation

Expose `assessRecord`, `RecordAssessment` and `lookupDiagnostic` from `@uwmd/verify`. Update `packages/uwmd-verify/src/{protocol,validator,metric-verification,receipts}.ts` and `implementations/python/uwmd.py`. Compare normalized reports across Python, TypeScript, CLI and MCP; test a client choosing an action with messages removed.

## Alternatives considered

Relaxing every stage would conceal incomplete term sheets. A single nullable pass flag cannot distinguish missing facts from inapplicable tests. Regexes over messages break on localization.

## Review disposition

Against merged RFC 0135: a valid source token outside the arithmetic budget blocks the dependent check only, not admission. Check-local NUM-02 and NUM-03 yield unverifiable, not a mismatch. Retain independent comparisons, REQ-06 for lost scale and REQ-05 for unsupported currency. Resolve evidence paths against the actual Envelope block shape, not calculator binding names.

The current minimal fixture supplies `total_units` (line 60) but lacks block address and class; its `scope:false` is not evidence of a missing price. Adopt cumulative scope fixes, one assessment, explicit unit inputs and pointer rules. No rent-roll gate at screening or network install: quote-only screens and offline review must work. Clarification: the current discriminator handles even `annotation`/`content` map keys (`block-kind.ts:1–14`); banning them simplifies portable addressing, not a repair for a demonstrated selection failure. The schema union is at `uw-document-envelope.schema.json:65–74,144–150`, not lines 79–88.

## Prior art

RFC 0116 distinguishes scaffolds from stated sections. RFC 0130 addresses unverifiable receipts. JSON Pointer supplies a shared address grammar.