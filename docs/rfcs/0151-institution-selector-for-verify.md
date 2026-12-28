---
rfc: 0151
title: Allocate the institution-config selector for the reference aggregate verify command
status: draft
author: UWMD maintainers
created: 2026-12-26
affects:
  - protocol-spec
  - core-library
  - conformance-corpus
  - tooling
depends_on:
  - 0097
  - 0109
  - 0136
---

# RFC 0151: Allocate the institution-config selector for the reference aggregate verify command

**Draft.** Design proposal. No normative text, schema or implementation
changes with this document. **[M]** marks a maintainer decision. No
threshold, comparison or financial rule is added or changed.

## Summary

`validate` accepts an explicit institution configuration
(`--institution <path>`). The aggregate `verify` command runs the same validation but can
only use a file that happens to sit beside the record: RFC 0097 and Protocol
§ VI.3.4 state that "no new `verify --institution` flag is allocated".
Allocate the selector for `verify`, with exactly the § VI.3.1 selection
rules and the § VI.3.3 refusals, so that one record gets one policy under
either command.

## Motivation

Protocol § VI.3.1 lets a caller select a configuration explicitly and says an
explicit path "suppresses automatic discovery entirely". § VI.3.4 then
withholds that selector from `verify`. Three things follow, each observed:

1. A record cannot be verified against a policy kept anywhere but its own
   directory.
2. A record that sits beside a configuration cannot be verified *without*
   it. `validate` can do both.
3. The same record gives two different `verify` results in two directories,
   and the shape of the result changes too: a `validation` member appears
   only when a neighbouring file exists.

### Smallest documents

One screening record `record.uwx.md` whose quick metrics state `dscr_noi:
1.25`, in two directories:

```
plain/record.uwx.md
adjacent/record.uwx.md
adjacent/.uw.institution.json     {"validation_overrides":{"dscr_warning_below":1.3}}
policy.json                       {"validation_overrides":{"dscr_warning_below":1.3}}
empty.json                        {}
bad.json                          {"validation_overrides":{"ltv_warning_above":"bad"}}
```

Under the builtin band the record raises nothing. Under a 1.3 warning
threshold it raises deal flag `FV-04`, which is a flag and not an error
(RFC 0109), so the exit code is 0 either way.

### Existing command boundary

The following synthetic invocations distinguish validation from the aggregate
command. Reproduce the boundary with the built CLI and an explicit policy;
this table is not a claim of a separate completed run.

| Invocation | Reference | Python |
|---|---|---|
| `validate plain` | clean, no flag, exit 0 | same |
| `validate plain --institution policy.json` | clean, `FV-04`, exit 0 | same |
| `validate adjacent` | clean, `FV-04`, exit 0 | same |
| `validate adjacent --institution empty.json` | clean, no flag, exit 0 | same |
| `verify plain` | exit 0; result has no `validation` member | no `verify` command; exit 1 |
| `verify adjacent` | exit 0; `validation` present with `FV-04` | no `verify` command; exit 1 |
| `verify plain --institution policy.json` | usage error "unknown flag", exit 1, empty stdout | no `verify` command; exit 1 |
| `verify adjacent --institution empty.json` | usage error, exit 1, empty stdout | no `verify` command; exit 1 |
| `verify plain --institution bad.json` | usage error, exit 1, empty stdout | no `verify` command; exit 1 |

The two hosts agree on `validate`. Only the reference has an aggregate
command, and it follows the text exactly: the flag is refused. The gap is in
the text, not in either host.

## Proposed change

| | Choice A — allocate the selector (recommended) | Choice B — `verify` never takes one, and says so | Choice C — keep the usage error, document it |
|---|---|---|---|
| Rule | `verify` accepts `--institution <path>`; § VI.3.1 items 1–3 apply unchanged | § VI.3.4 states the aggregate uses only the adjacent file and that a caller needing another policy runs `validate --institution` and the other checks separately | § VI.3.4 states the flag is a usage error with empty stdout |
| Makes impossible | one record under two policies depending on the command used | a single aggregate result under a chosen policy; verifying a record beside a config without that config | the same as B, and a caller cannot tell a mistyped flag from a withheld one |
| Documents valid today that become invalid | none | none | none |
| Invocations that change | `verify … --institution <path>`: usage error becomes a result | none | none |
| Published results that move | none | none | none |

### Choice A in full

1. **Selection.** When `verify` runs its validation branch, it selects one
   configuration by § VI.3.1: the explicit path if supplied, resolved from
   the working directory; otherwise the file adjacent to the lexically
   resolved record path. An explicit path suppresses the adjacent file, with
   no merge and no fallback.
2. **Refusal.** A selected file that cannot be read or is malformed is the
   § VI.3.3 error. As today for an adjacent file, the aggregate reports it in
   place of the validation branch (`validation: { "error": … }`), computes no
   validation or replacement-funding result, and exits 1. The other branches
   still run.
3. **Syntax.** `--institution <path>` or `--institution=<path>`, at most
   once. A missing or empty path (`--institution=`, or an empty argument)
   or a repeated selector in any mix of spellings is a usage error: exit 1,
   empty stdout, no config read. Count occurrences before flag-map reduction;
   the current parser overwrites repeats and accepts empty `=` values.
4. **Branch not run.** With `--integrity` or `--policy` alone the validation
   branch does not run and no configuration is read. Use the actual predicate:
   validation runs iff `validate === true` or none of `validate`, `integrity`,
   `policy` is `true`. Thus `--validate --integrity` and
   `--validate --policy` consume the selector; `--integrity --policy`
   does not. Supplying it when that predicate is false is a usage error
   with exit 1 and empty stdout, before reading the config. **[M]**
5. **No config wanted.** A caller verifies a record without its adjacent
   file by selecting a configuration with no overrides (`{}`), as `validate`
   already allows. No second flag is allocated. **[M]**
6. **Unchanged.** Receipts still load no configuration (§ VI.3.5). `verify`
   stays outside the § II.6a.1 subcommand table.

### Exact wording

§ VI.3.1, item 1, replace the second sentence:

> The reference CLI's `--institution <path>` option selects it, on `validate`
> and on an aggregate command that runs validation (`verify`).

§ VI.3.4, replace the final paragraph:

> The reference filesystem CLI's `verify` validation branch selects its
> configuration by § VI.3.1 and MUST accept `--institution <path>` and
> `--institution=<path>`. It propagates the typed validation-operation failure
> in place of that branch's result and cannot report the branch as passed;
> its other independent operations are unaffected. The selector is read only
> when the validation branch runs: `--validate` is true, or none of
> `--validate`, `--integrity`, `--policy` is true. Supplying it when that
> predicate is false, supplying it more than once (before flag-map reduction),
> or supplying a missing or empty path is a usage error: exit 1, empty stdout,
> and no selected-config read. This syntax requirement applies only to the
> reference filesystem CLI. Other driven implementations may expose the
> optional selector under § II.6a.2; pure APIs retain the existing explicit
> configuration parameter and do not acquire a filesystem or CLI requirement.
> Other filesystem adapters retain § VI.3.1 selection rules without being
> required to add this flag.

§ II.6a.1, `validate` row, invocation column:

> `<bin> validate <file> [--institution <config.json>] --json`

§ II.6a.2, append to the selected-config paragraph:

> The explicit selector is optional for a driven implementation; one that
> does not accept it has the cases that need it skipped (§ II.6a.5).

### Required invocation controls

These are proposed expectations. Each must be implemented and tested before
claiming support for the selector. A12 makes unused selectors a refusal; A7
shows how an explicit empty policy suppresses discovery.

| Case | Invocation | Result |
|---|---|---|
| A1 | `verify plain` | no config; defaults |
| A2, A3 | `verify plain --institution policy.json` (both spellings) | explicit; `dscr_warning_below` applied |
| A4 | `verify plain --institution bad.json` | malformed at `validation_overrides.ltv_warning_above`, exit 1 |
| A5 | `verify plain --institution missing.json` | unreadable, exit 1 |
| A6 | `verify adjacent` | adjacent; applied |
| A7 | `verify adjacent --institution empty.json` | explicit; nothing applied |
| A8, A9 | `verify adjacent --institution bad.json` / `missing.json` | refused; no fallback to the adjacent file |
| A10, A11 | selector without a path; selector twice (same, `=`, or mixed spellings) | usage error, exit 1, empty stdout, no config read |
| A17 | `--institution=` or `--institution ""` | same usage error |
| A18 | `--integrity --policy --institution policy.json` | same usage error |
| A19 | `--validate --integrity --institution policy.json` | validation runs, explicit policy consumed |
| A20 | `--validate --policy --institution empty.json` | validation runs, explicit empty policy suppresses discovery |
| A12 | `verify plain --integrity --institution policy.json` | usage error |
| A14 | `verify adjacent --integrity` | validation not run; no config read |
| A15 | `verify ../plain/record.uwx.md` from `adjacent/` | no config: the record's directory decides, not the working directory |
| A16 | `verify record.uwx.md --institution ../policy.json` from `plain/` | explicit path resolved from the working directory |


## Scope of the proposal

Prelaunch 4.x; no compatibility layer. No document or configuration changes
meaning: `verify` without the selector behaves exactly as today. The only
invocations that change are ones that fail today with a usage error.

## Conformance impact

New `institution-config` cases for the aggregate, marked as starter checks
unless maintainers move `verify` into § II.6a.1: A2, A4, A5, A7, A8, A10–A12,
A17–A20 and all repeated-selector spelling combinations.
No existing case changes.

## Reference implementation

Follow-up. **Reference:** inspect raw selector occurrences before `parseFlags`
reduces them to a map; reject repeats, missing and empty paths. Add the flag
to `verify`'s accepted-flag list and usage text, enforce the actual validation
predicate before reading any selected file, and pass its path to the existing
loader only when validation runs. **Python:** nothing,
until it has an aggregate command; its `validate` already agrees.
**Corpus:** the cases above. **API surface:** none.
**Test plan:** the aggregate table against the reference CLI, including
empty/repeated/unused selectors and mixed branch flags; the four `validate`
controls against both command lines. Python has no aggregate command here.

## Alternatives considered

Choices B and C are in the table. An environment variable or a
frontmatter pointer to the policy was also weighed and rejected: § VI.3.1
forbids selecting by frontmatter ids, and a hidden ambient selector is the
kind of undeclared input the refusal rules exist to exclude.

## Unresolved questions

- **[M]** Approve reference-CLI-only syntax, with repeated, empty and unused
  selectors refused; read-and-ignore is withdrawn from the recommendation.
- **[M]** Whether the aggregate result should always carry a `validation`
  member. Today it is present only when a configuration or part sources
  exist, so `verify plain` and `verify adjacent` differ in shape as well as
  content.
- **[M]** Whether `verify` becomes a § II.6a.1 subcommand with a result
  schema, or stays a reference aggregate.
- **[M]** Whether a usage error under `--json` should print `{ "error" }` on
  stdout. Today stdout is empty.

## Prior art

RFC 0097 (selection, refusal and the withheld flag), RFC 0109 (deal flags
are not errors), RFC 0136 (the assessment the aggregate reports).
