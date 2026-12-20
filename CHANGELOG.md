# Changelog

All notable changes to UW Markdown — the format spec, the protocol spec, the
reference library `@uwmd/core`, the conformance corpus, and starter tools — are
documented here. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project follows semantic versioning per surface (the format, the
protocol, and each package each carry an independent semver).

## [Unreleased]

## [4.5.0] - 2026-12-20

### Release

- All eight packages move to 4.5.0 together; receipts name `@uwmd/verify` 4.5.0 as the engine.

### Changed

- RFC 0138: distinguish NOI and NCF coverage and debt yield. State scheduled
  and amortizing service side by side, reconcile operating expenses and
  below-NOI provisions, and check sizing choices separately from ratios.
  Verify in-place and stressed ratios from their own inputs, reconstruct
  standalone numerators. Check both stated in-place and stress subtotals and
  select available loans before preferring seniors. Round-trip reserve placement
  in multifamily, hotel, senior housing and student housing workbooks.

- RFC 0137: Envelope 3.0 replaces 2.0 for JSON, XML, CSV, document signatures and structured receipt subjects. Decimal scale is part of identity; Lite financial identity is unchanged.

- RFC 0137: add an exact source projection, `canonical-record`, read-only MCP
  canonical text and guarded rent-input previews with byte-bound approval.

- RFC 0136: `assessRecord` and the `assess` command report structural admission,
  stage readiness, current inventory and arithmetic assurance separately. The
  Python verifier and MCP expose the same assessment. Receipt warning counts
  exclude arithmetic requirements and numeric refusals. Non-formula summaries
  remain visible without lowering assurance. Unsupported asserted extensions
  receive REQ-05. Intake comparisons use declared currency and period.

- RFC 0136: Separate stage readiness from structural admission. Screening no longer
  requires debt or a validation block. Explicit all-equity and single-owner
  exclusions cannot conceal contradictory statements. Diagnostic actions,
  parameters and Envelope pointers are machine-readable; `annotation`,
  `content` and `prose` are reserved variant names.

- Use exact arithmetic for the builtin metric dictionary and starter packs.
  Monetary cards report at document currency precision rather than fixed cents.

- RFC 0135: admit bounded decimal tokens, evaluate `decimal-core-1` declarations
  with reduced rationals, and post signed accruals using calendar day counts and
  currency minor units. TypeScript and Python check the same read-only vectors.

- Derive monthly and annual debt service independently to cents from the verifier's stabilized payment calculation. Conflicting numeric rate keys now return `ambiguous_rate` instead of selecting one rate.

- Add `@uwmd/signing/browser` for document, block and receipt verification
  without Node builtins. Signing no longer depends on `@uwmd/core`.

- Fix waterfall outcome and schedule comparisons to use Protocol §VIII.5 decimal quantization. Half-cent ties such as `1.005` now round to `1.01`, matching the Python verifier.

- Pin the exact Python 3.12.3 production-evidence cell to Ubuntu 24.04, the newest image setup-python provides it for; the current-3.12 cells keep the latest runners.

- Built-in asset-class registries (calc packs, size intensives, defaults, workbook layouts, class sections and stage overlays) now read only their own entries. An `asset_class` that names an inherited object member such as `constructor` or `toString` resolves to no entry: validation reports `INVALID-ASSET-CLASS-001` instead of throwing, and receipt issuance refuses with `RCP_PACK_UNRESOLVED`.
- The Excel formula emitter and the unit rounding defaults now read only their own built-in entries. A function named after an inherited object member such as `constructor` or `toString` is refused with `EXCEL-EMIT-FN` instead of emitting an invalid formula, and a calculation whose `unit` names one rounds at the default 6 places (Protocol §VIII.5) instead of failing with `CALC-TYPE-001`.

## [4.4.0] - 2026-11-19

### Released

Annotated `v4.4.0` targets `c10095f8222b77fc2dee5c96cafd67ff8e292871`. The release workflow published all 8 packages at 4.4.0 with provenance, each the `latest` dist-tag with that `gitHead`. Registry integrity, signatures and attestations and a fresh downstream install pass. The published CLI passes the portable conformance suite 687/687 ([read-only verification run](https://github.com/UWMD-OSP/UW-Markdown/actions/runs/44671585437)). Security advisory [GHSA-9w76-w6hc-pwj7](https://github.com/UWMD-OSP/UW-Markdown/security/advisories/GHSA-9w76-w6hc-pwj7) is published with 4.4.0 as the patched version.

- Align contributor guidance with neutral maintainer routing and the first outside RFC or PR arrival trigger, including the public comment window.

- Retire configured personal-identity clearance and its CI job; names, handles and emails are allowed. Default tracked-content checks need no configuration; the eight generic rules, public language guard and credential/secret protections remain unchanged.

- Enforce the eight-package launch set, exact manifest/lockfile dependency pins and 5.0.0 launch boundary; newly prepared prelaunch publications require 4.x while source audits retain the existing mixed baseline.

- Align malformed input-hash validation and JSON/XML/CSV refusal under accepted RFC 0133, with error-severity INT-16 and unchanged META-05 predicates.

- Accept RFC 0133: error-severity INT-16 owns malformed input-hash syntax; JSON, XML and CSV retain that refusal code, with META-05 unchanged.

- Accept RFC 0132: separate physical occupancy from same-period collected-rent economic occupancy, preserve explicit zero, and expose unavailable reasons in rent-roll derivation and the editor.

- Accept RFC 0131: preserve authored statement aggregates, require complete declared detail for computed subtotals, and expose missing prerequisites and whole-dollar disagreements.

### Security

- `parseUWFile` (`@uwmd/verify`, re-exported by `@uwmd/core`) builds its section, prose, history, extension and variant maps without a prototype, reads them through own members only, and refuses `__proto__`, `constructor` and `prototype` as a section id or variant with `RESERVED_SELECTION_KEY`. A Markdown block could previously write onto `Object.prototype` or keep content out of validation and the semantic digest (GHSA-9w76-w6hc-pwj7).

### Release

- All eight packages move to 4.4.0 together; receipts name `@uwmd/verify` 4.4.0 as the engine.

### Added


- Attributed loan-quote, offering-memorandum and appraisal fact profiles with explicit projection candidates.
- Independent Python Reader and Verifier support, bounded pro-forma assessment, and property and lease-up cash-flow verification.
- Committed-source build identities and a release-pinned synthetic quickstart, checked against published tools and current source.

### Changed

- Document local PR merges using the public maintainer identity, with exact-head CI and author/committer verification before a normal push.

- Align all twelve builtin asset classes with the metric dictionary, declared size and LTV-basis rules, workbook layouts and verification profiles.
- Retain physical block history and provenance across full-record representations; strengthen carrier, archive and source admission.
- Explain receipt coverage and embedded versus detached authentication; distinguish unverifiable receipt outcomes with exit code 3.
- Refresh site navigation, responsive layouts, canonical/social metadata, accessibility and runnable data-lake guidance.

### Fixed

- Correct the self-storage economic-occupancy explanation to match RFC 0132's same-period collected-rent inputs, excluding other income and preserving the distinction from physical occupancy.

- Verify receipt signatures and results against one detached snapshot, and resolve held inputs through own properties only.
- Apply shared half-away reporting ties and keep commercial income and concentration on the same tenant population.
- Preserve aggregate-only operating income and expenses, including exact authored fractional totals, across editor input edits and reload.

- Exclude generated local Workers middleware from source lint checks (#638).

- Open the hosted editor from the standalone viewer's Lite link, including local-file use (#636).

- Improve light-theme syntax-token contrast in documentation code samples (#634).

- Harden provenance, currency, calendar, cash-flow and receipt checks, with deterministic and independent conformance controls.
- Correct workbook formulas, capital-stack service, mixed-use import and missing-value rendering.
- Repair published sample loading, editor rename/download behavior, viewer keyboard controls and sparse-record summaries and batch exports.
- Package the VS Code extension as a licensed bundled runtime; refresh supported dependency resolutions and verify the produced archive.

## [4.3.0] - 2026-10-15

### Released

The 4.x series established Format 3.0, Protocol 4.1.0 and the reference toolkit's independently versioned packages, including detached document signatures and verification receipts. The [version matrix](VERSIONS.md) records published pairings, and [GitHub Releases](https://github.com/UWMD-OSP/UW-Markdown/releases) records the individual publications. Earlier 4.x entries are consolidated here as prelaunch history.
