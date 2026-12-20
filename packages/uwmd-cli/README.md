# `uwmd` — UW Markdown CLI

The standalone command-line installer for [UW Markdown](https://github.com/UWMD-OSP/UW-Markdown) — an open standard for commercial real-estate underwriting documents.

This package is a thin wrapper around [`@uwmd/core`](https://www.npmjs.com/package/@uwmd/core) so that anyone can use the tooling without cloning the monorepo.

## Install

No install needed — run via `npx`:

```bash
npx @uwmd/cli <command> [args]
```

Or install globally:

```bash
npm install -g @uwmd/cli
uwmd <command> [args]
```

## Commands

| Command | What it does |
|---|---|
| `uwmd init [--output <file>]` | Scaffold a blank `.uwx.md` deal file (default `new-deal.uwx.md`); name it with `--output`, not a file argument; refuses to overwrite an existing file |
| `uwmd parse <file>` | Parse and emit canonical JSON |
| `uwmd assess <file> [--stage <stage>] [--requests <file.json>] [--intake <file.json>] [--json]` | Report validity, readiness, inventory and claim verdicts. Requests are a JSON array of objects naming a `check` with optional `mode` (`compare` or `compute`), `period` and `path`. Intake entries pair an Envelope JSON Pointer `path` with a `unit`. Invalid or unsupported records and failed arithmetic exit 1. Readiness gaps alone exit 0. |
| `uwmd validate <file>` | Run the full Format validator and print issues |
| `uwmd verify <file>` | Report `assessment`, recompute stated metrics (a disagreeing one exits 1; one with absent inputs is reported `unverifiable`), and verify integrity (hash chains) and provenance; `--signing --keystore=<store>` also checks block signatures, and `--document-signature=<artifact> --keystore=<store>` requires an authenticated document snapshot (RFC 0084). Both need the optional `@uwmd/signing` package |
| `uwmd sign-document <file> --key=<signer.json> --out=<signature.json>` | Write a detached document snapshot signature (RFC 0084). The output must be a new file; `--signed-at=<ISO instant>` pins the signing time |
| `uwmd receipt issue <file>` / `uwmd receipt verify <file> <receipt.json>` | Issue or verify a detached verification receipt (RFC 0016) |
| `uwmd render <file>` | Render to `chat`, `summary`, or full markdown |
| `uwmd edit <file> <op.json>` | Apply an `EditOperation` (starter editor) and write back |
| `uwmd calc <file> <calc.json>` | Evaluate a calc declaration (§VIII expression notation) |
| `uwmd compact <file>` | Strip superseded blocks (`--dry-run`, `--output`) |
| `uwmd diff <a> <b>` | Diff two `.uwx.md` files at the section level |
| `uwmd summary <file>` | One-screen deal summary |
| `uwmd export <file.uw.md>` | Write a digested, model-lossless `.uw.json` sibling |
| `uwmd formats` | List registered machine representations |
| `uwmd convert <file> --to uw-json\|uw-xml\|uw-csv-bundle` | Convert Markdown, verified JSON/XML, or normalized CSV ZIP bundles |
| `uwmd manifest` | Print the implementation manifest JSON: core, Protocol and Format versions, and capabilities (the `@uwmd/verify` version goes to stderr) |

`uwmd --version` (or `-V`) prints the @uwmd/core, @uwmd/verify, Protocol and
Format versions (`@uwmd/verify` from 4.1.0). Through 2.17.0, `--version` printed the help text; with those
versions, use `uwmd manifest`.

The read-only command `uwmd verify-cash-flows <file> [--variant <name>] [--json]`
checks stated dated-cash-flow metrics with the existing verifier. Exit 1 means
a failed metric or an input refusal; verified, unverifiable and not-applicable
results exit 0 and say which in `status`. It is available from CLI 2.10.0. See the
[workflow and limitations](../../docs/PROPERTY_CASH_FLOW_WORKFLOW.md#check-stated-cash-flow-metrics-from-the-cli).

Every Verifier obligation has one read-only subcommand, which the shared
conformance driver runs (RFC 0115, Protocol §II.6a.1): `verify-metrics`,
`verify-cash-flows`, `verify-property-cash-flows`, `verify-waterfall`,
`verify-capital-stack`, `verify-lease-up`, `verify-receipt <receipt.json> <file>`,
`verify-reserve-accounts` and `verify-reserve-draws`. Each prints one JSON result
with `--json`. A failed verification exits 1; an absent or unverifiable subject
exits 0, except that the two reserve verifiers keep their §VIII.11/§VIII.12
contract (unverifiable exits 1). `verify-receipt` holds no calculation pack, so a
pack-named result is `unverifiable` (RCP-05); `uwmd receipt verify` keeps the
pack-based check. `uwmd verify` remains the combined validation, metrics,
integrity and provenance command.

The read-only command `uwmd inspect-property-cash-flows <file> [--json]`,
available from CLI 2.10.0, inventories exact
lease-up variants, periods, supplemental rows and stated metric names so an
author can prepare an RFC 0045 assembly plan without guessing the source
shape. It never assigns cash-flow categories, dates, zeros or assertions. See
the [workflow and limitations](../../docs/PROPERTY_CASH_FLOW_WORKFLOW.md#prepare-a-real-deal-plan-without-inventing-inputs).

Run any command without arguments for usage help.

## Calculation context files (source implementation)

The source checkout adds `--calc-context <JSON file>` to `calc` and `refine`.
This flag is included in the 2.8.0 release line. After building the
checkout, run from the repository root:

```sh
npm run cli -- calc deal.uwx.md "dcf.annual_cash_flows@Y3.noi" --calc-context context.json --json
npm run cli -- refine deal.uwx.md --targets year_three_noi_per_unit --calc-context context.json --json
```

`year_three_noi_per_unit` must be a calculation declared in the deal. A context
file can contain `{"sectionVariants":{"dcf":"base"},"overrides":{}}`.
Variants select period references only. Overrides use exact paths and JSON
scalars, preserving zero and null. `calc` supports ordinary and period overrides;
`refine` rejects ordinary scalar overrides and requires canonical period keys.
Inspect refinement's `diagnostics.period_inputs` for excluded outputs.

See the [complete source guide](../../docs/CALCULATION_CONTEXT.md)
for context validation, missing inputs, Excel export and library usage.

## Library use

If you're writing TypeScript / JavaScript and need programmatic access to the parser, validator, renderer, or calc engine, depend on [`@uwmd/core`](https://www.npmjs.com/package/@uwmd/core) directly:

```bash
npm install @uwmd/core
```

```js
import { parseUWFile, validateUWFile, evaluateCalc } from '@uwmd/core';
```

## Conformance

This CLI is the reference implementation of the UW Markdown protocol's Reader and Verifier tiers and its six optional verification profiles, and it ships the starter-product editor. It hosts no agents; an unknown command exits 1 before it reads any file. See the [protocol spec](https://github.com/UWMD-OSP/UW-Markdown/blob/main/spec/UW_PROTOCOL.md) for what each tier and profile guarantees.

## License

[MIT](https://github.com/UWMD-OSP/UW-Markdown/blob/main/LICENSE) © UW Markdown contributors.

### Project verified lease-up amounts (2.8.0)

```sh
uwmd project-lease-up deal.uwx.md cash-dates.json --json
```

The plan requires exact `source_variant`, explicit `day_count` and a complete
`cash_dates` array of `{ period, date }` mappings. Success emits a JSON candidate
with source digest and binding evidence. Refusals exit 1 and retain nested
diagnostics with `--json`. No input files are edited. This partial stream covers
rent receipts, concessions and TI/LC only; it is not a complete DCF.

### Property cash-flow assembly (2.9.0)

`uwmd verify-property-cash-flows <file> <plan.json> [--json]` (RFC 0115; `assemble-property`
before 4.x prelaunch, no alias) emits a read-only candidate
for explicitly covered unlevered, pre-tax cash flows in one declared currency.
It preserves source evidence and refuses missing or overlapping coverage. The
plan and source are not edited; no financial inputs are inferred. Available
since CLI 2.9.0.
See the [synthetic workflow](../../docs/PROPERTY_CASH_FLOW_WORKFLOW.md).
