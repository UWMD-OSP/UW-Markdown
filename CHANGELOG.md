# Changelog

All notable changes to UW Markdown — the format spec, the protocol spec, the
reference library `@uwmd/core`, the conformance corpus, and starter tools — are
documented here. The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and the project follows semantic versioning per surface (the format, the
protocol, and each package each carry an independent semver).

## [Unreleased]

### Added

- Independent example-figure arithmetic guard, including fragments and ZIP
  members, with an explicit inventory of missing inputs for unchecked figures.
- Draft RFCs 0139–0144: separate operating and capital-event distribution
  ladders, zero and negative base rent, assessment values as exact decimal
  strings, per-size and per-period units, the LTV basis of a leasehold loan
  after a fee sale, and class-specific reserve components. Proposals only;
  no contract changes.
- Draft RFCs 0145–0151, from an independent implementation of four optional
  profiles written from the text: where `round_to` applies in a stochastic
  summary and the sampler in full, the order of sensitivity and stochastic
  refusals with result schemas and a transport, the portfolio edge registry
  and `PORT` triggers, pro-forma report spellings and open rules, five small
  text corrections, an envelope identity for market-data documents, and an
  institution-config selector for the aggregate `verify` command. Proposals
  only; no contract changes.
- `npm run hunt`: a seeded differential hunt that runs generated documents for
  all twelve builtin classes through the reference and Python Verifiers as
  long-running workers, shrinks each disagreement and checks single-host laws.
- `conformance/vectors/host-agreement.json`: documents on which the two hosts
  once answered differently, with the answer the accepted text decides, read by
  a test in each host.
- The independent Python implementation gains standard-library modules for the
  sensitivity, stochastic, portfolio and pro-forma profiles, each written from
  the specification, the RFCs and the fixtures' input files before its
  expectations were read. `run_profile_cases.py` compares them with the
  conformance expectations and lists every difference the normative text does
  not settle. The Python manifest is unchanged and claims no optional profile.

### Changed

- Reconcile fictional example detail and summaries, forward sale proceeds,
  returns, payment schedules, sensitivity formulas and review narratives;
  regenerate the affected example copies and conformance evidence.
- Clarify gross office leases and the buyer's tax allowance, exclude the
  loan fee from unlevered returns, weight the retail lease term by base rent,
  and reconcile risk components and approval conditions with their totals.
- Draft RFCs 0147, 0148, 0150 and 0151: identify the existing independent
  profile modules and remaining proposal scope; clarify portfolio item
  admission, explicit endpoint amendment and projection failure; complete
  pro-forma diagnostics and schema-field rules with an explicit prerequisite
  amendment preserving current results; retain both market-data carrier
  alternatives and current consumer behavior; limit the institution selector
  requirement to the reference CLI and refuse repeated, empty or unused
  selectors. Draft RFC 0146 additionally permits identified API adapters for
  portable operations with unchanged claim obligations. Proposals only.
- Examples: the Agave Court debt section now says in prose that its single
  annual debt-service row is an illustration beside the 360-month
  amortization term, and states what a monthly schedule would show. No stated
  figure changes.
- Examples: the Parkview record keeps its 5,040,000 loan and now shows it as
  an exception to one stated set of sizing limits (70% loan to value, 1.25x
  coverage, 9% debt yield; debt yield governs). Year-1 debt service is the
  interest-only 296,100; the amortizing payment is 357,762.04 a year; coverage
  is stated for both. The stress section's 1.00x and 7% are named stress
  floors, and the sale repays the scheduled 4,762,722 balance, so the return
  is 6.57% and the multiple 1.35x. The reviewed copy, the Lite twin, the
  conformance copies and their recorded baselines follow.
- `verify-indexes` reads the tracked tree once for both content policies and
  looks at a whole file before it looks line by line. The findings are the same.
- The conformance runner starts independent CLI processes side by side, at most
  four at a time, and does not run a group of checks whose cases are not
  selected. Every case and assertion still runs in the default run.
- `npm run build` and `npm run typecheck:tests` compile all packages in one
  incremental process. `npm run check` runs the configured gate in one command, and
  `npm run check:quick` only what the changed files can affect, with a list of
  what it did not run. `verify-packages` lists all tarballs with one npm call.
- The optional conformance profiles can be checked with the language-agnostic
  driver: 361 of their 391 checks are portable, up from 17, and the runner
  README gives a reason for each of the other 30. Where the CLI protocol has no
  subcommand for a question, the driver calls an adapter (`--adapter`) that an
  implementer writes around their own library; its contract and a reference
  adapter are in `conformance/runner/`. A claimed profile whose cases need an
  adapter fails without one. Each result names one outcome: passed, failed,
  skipped or unverifiable. `--jobs` runs cases in parallel. No expectation,
  specification or package API changes.

### Fixed

- Preserve frontmatter metric precision with a leading byte order mark while
  retaining original source bytes, edit offsets and signing digests. Regression
  checks cover parsing, verification, assessment, exact edits and signing with
  LF and CRLF line endings.
- Select frozen JSON expectations in the direct validation API comparison;
  module and standalone profile assertions remain covered by the case runner.
- Enforce complete Format §4.24 sizing admission in both hosts, including null,
  own identity fields, finite values, closed members and the selector union and
  function association. Shared synthetic vectors cover direct and document paths.
- Refuse nonfinite operands in portable statistic comparisons and distinguish
  JSON booleans from numbers in exact comparisons.
- Settle interrupted hunter requests before restart on exit and timeout; retain
  60 unresolved ledger observations as report-only and identify assessment
  numeric differences by check, path and actual values.
- Refuse malformed stochastic distribution kinds with the typed diagnostic;
  guard malformed portfolio endpoint and projection-type carriers and nontext
  pro-forma family classification.
- Include example arithmetic, hunter tests, portable-runner tests, independent
  host tests and profile comparison in gate plans. Planning writes no cache.
- Keep RFCs 0139–0151 as proposals, correct available-module and support-evidence
  descriptions, make RFC 0147 the fixture 07 owner, and state acceptance blockers.
  Retain reproducible rationale and worked examples in the drafts.

- Workbook export emits one warning listing omitted nonzero statement lines,
  with source paths and unrounded amounts. Reports use the same selection for
  one note and warning. Totals and other numeric views are outside this check;
  summary CSV and collection selection are documented without omission warnings.
- Collection CSV retains projected metric objects as JSON. Lake CSV input
  refuses duplicate columns and mismatched row widths. Conflicting fact
  identities warn before an existing load plan replaces their values.
- Dotted CSV view columns warn when one source value displaces another;
  canonical tables retain both values and the existing view mapping is unchanged.
- Office workbooks include stated expense reimbursements and other income in
  live EGI formulas and editable round trips; contradictory stated totals refuse
  export instead of silently omitting those income lines. Documents without
  either member retain their existing statement layout.
- RFC 0138: a multifamily `noi_model`, in-place object or shock that states
  partial `expenses` reports its unverifiable operating composition in both
  hosts, also when no subtotal is stated. Shared vectors pin the trigger list
  and compare whole claims for records refused at admission.
- RFC 0089: the UW XML 3.0 schema no longer lists `number` as a value type; the
  mapping already forbade it and both decoders refuse it. The TypeScript CSV
  decoder compares descriptors with the restored logical record, as Python does.
- `uwmd validate`, `verify` and `assess` with `--json` answer a missing file or a
  parse refusal with one `{ "error": … }` record on stdout, as Protocol §II.6a.2
  requires.
- RFC 0136: a claim whose `>` guard compares two inputs names a missing or null
  input on either side, in both hosts, instead of an unsupported rule.
- `applyEdit` frontmatter writes keep a comment after the value, write `$` as
  text, and no longer overwrite the next line when a key has no value on its
  own line: `frontmatter_set` refuses that key and the stamp is skipped.
- `parseUWFile` refuses a block whose repeated member name first held an array
  or object and then another value with `SOURCE_BLOCK_MALFORMED` (Format §2.4)
  instead of throwing an untyped error.
- The Python `verify-metrics` reports a statement whose formula inputs are
  absent with the reason `missing_or_null_input` (RFC 0135), as the reference
  and `conformance/metrics/expected.json` do.
- The Python `verify-reserve-accounts` and `verify-reserve-draws` keep the
  registered code of a source refusal, such as `SOURCE_BLOCK_MALFORMED`
  (Format §2.4), as its other commands do.
- A cumulative capital-stack sizing figure (`through`) over a tranche that
  states no `position` is `unverifiable` in both hosts (Format §4.24). The
  reference counted such a tranche in and could report `verified`; the Python
  host left it out and could report `failed`.
- `verifyCapitalStack` reports a `sizing` member that is not an array, or an
  entry that is not a well-formed declaration (Format §4.24, `CS-03`), as
  `unverifiable` instead of throwing an untyped error; the Python host no
  longer reports an empty object in that place as `verified`.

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
