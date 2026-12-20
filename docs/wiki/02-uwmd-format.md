# 02 — The `.uw.md` format

Format 3.0 is the only format the reference library reads ([RFC
0081](../rfcs/0081-one-format-one-protocol.md)): bare section payloads with an
inline nested `_meta`, a block digest over the block minus `_meta`, and one
home for each fact. A missing or other `uw_version` is refused at parse as
`UNSUPPORTED_FORMAT_VERSION`. Phase 4 deleted the old readers, the migrators
and the one-off re-authoring scripts; there is no migration path in the
product. Release 4.0.0 carries it, labelled Format 3.0 and Protocol 4.0.0;
3.0.0 is the last release that reads older formats.


> The normative contract is [UW_FORMAT_SPEC.md](../../spec/UW_FORMAT_SPEC.md) (Format 3.0) and [UW_PROTOCOL.md](../../spec/UW_PROTOCOL.md) (Protocol 4.1.0), carried by core/CLI 4.2.0; core/CLI 4.0.0, 4.0.1 and 4.1.0 carry Protocol 4.0.0.

> **Representations:** `.uw.md` is the human-readable Lite representation; `.uwx.md` is the structured representation. Their normative sources are [UW_LITE_SPEC.md](../../spec/UW_LITE_SPEC.md) and [UW_FORMAT_SPEC.md](../../spec/UW_FORMAT_SPEC.md) (Format 3.0). Types live in [types.ts](../../packages/uwmd-verify/src/types.ts); see [07](07-data-model-reference.md).

## Anatomy of a file

A `.uw.md` file is three things stacked in one Markdown document:

```
┌─ YAML frontmatter ────────────────────────────────┐
│ uw_version, deal_id, deal_name, asset_class,       │  deal-level metadata
│ status, deal_stage, quick_metrics, flags, …        │  (UWFrontmatter)
└────────────────────────────────────────────────────┘
# Prose heading + narrative (human-readable)

```json uw:section=noi_model source=agent/underwriter ts=… v=2 confidence=high
{ "_meta": { … }, "_notes": "…", …section fields… }     ← a data block
```

…repeated per section, newest block last; superseded blocks kept inline…
```

Three coordinated representations:
- **Prose** — Markdown narrative a human reads. Carried per-section in
  `ParsedUWFile.prose`.
- **Data blocks** — fenced ```` ```json uw:… ```` blocks. Each is a `UWBlock`:
  an `annotation` (parsed from the fence line), a `_meta` provenance object, an
  optional `_notes` string, and the section's JSON fields.
- **History** — supersede semantics keep prior versions of a block inline
  (marked `superseded`), so the file is an append-only audit trail.

## Frontmatter

Parsed into `UWFrontmatter`. Key fields: `uw_version` ("3.0"), `deal_id`,
`deal_name`, address fields, `asset_class` (`AssetClass` union), `status`,
`deal_stage` (`DealStage`), `quick_metrics`
(`UWQuickMetrics` snapshot), `flags[]`, `blocking_flags[]`.

`scenario` is an optional single business plan: eight standard plans or a
reverse-DNS extension (RFC 0072, Format §2.2b). Unlisted, retired or malformed
values warn `DQ-07`, including in 2.x files. `asset_subtype` stays open;
`build_to_rent` is defined only on `multifamily`. Frontmatter governs subtype
identity, with the property value as an absent/null fallback. BTR carrier
conflict or class scope warns `DQ-08`/`DQ-09`. All are descriptive identities;
no calculations or defaults depend on them.

> **YAML subset only.** Frontmatter MUST use the restricted YAML subset in the
> spec's Appendix D — scalars, simple mappings, dash-prefixed sequences. Anchors,
> tags, block scalars, flow-style mappings and non-empty sequences, complex keys,
> and directives are rejected with `UNSUPPORTED_YAML_FEATURE`. Admitted scalars
> keep their YAML 1.2 meaning: escapes in double quotes, `''` in single quotes,
> indicators inside quotes are content, and ` #` outside quotes starts a
> comment. Both readers share this in `yaml-scalar.ts`.

> **Block JSON is I-JSON (RFC 0106).** Each `uw:section` body must be one JSON
> object with unique member names (after escape decoding), finite binary64
> numbers and no unpaired surrogates. Anything else, in a current or a
> superseded block, refuses the whole document with `SOURCE_BLOCK_MALFORMED`
> (category `parse`), in strict and non-strict mode alike.

## The fence annotation

The opening fence carries inline key=value metadata, parsed into
`UWFenceAnnotation`:

```
```json uw:section=debt_structure source=agent/debt-structurer ts=2026-04-24T15:42:00Z v=2 superseded=false confidence=high variant=…
```

`section` is required; `source`, `ts`, `v`, `superseded`, `variant`, `confidence`
are recognized; unknown keys are preserved.

## The `_meta` object (provenance)

Every data block begins with `_meta` (`UWMeta`). This is the backbone of the
provenance model (`UW_FORMAT_SPEC.md` Part III). Core fields:

Field | Meaning
---|---
`section` | Section ID this block belongs to
`version` | Monotonic integer; bumped on each supersede
`superseded` | True once a newer version replaces it
`source` | Where the value came from (`SourceTag`; e.g. `agent/risk-rater`, `manual`, `document/rent_roll`, or a canonical short tag)
`agent_id` / `agent_version` | Producing agent identity (null for manual)
`actor` | Who performed the write (`"UWMD maintainers"`, `"system"`, …)
`timestamp` | ISO-8601
`confidence` | `high` \| `medium` \| `low`
`human_review_required` | Gate: true means a human must check before advancing
`flags[]` | Machine-readable anomaly tags (snake_case)
`input_hash` | Reproducibility anchor (`sha256:…`) or null

Optional integrity / quality fields (`UWMeta`, spec Part III §3.4):
`partial`, `provisional`, `field_overrides[]` (per-path overrides), `content_hash`
(sha256 of canonicalized content), `parent_hash` (the superseded block's
`content_hash`, forming a verifiable chain).

Universal optional field: every block also accepts a top-level **`_notes`** string
(free text, never validated, never consumed by agents/engine).

## The section registry (§4.0 – §4.22)

`UW_FORMAT_SPEC.md` Part IV registers **23 numbered subsections**: **21
standard data sections (§4.0–§4.20)** + the extension meta-spec (§4.21) + gaps
(§4.22). "The 21 standard sections" = §4.0–§4.20.

§ | ID | Section
---|---|---
4.0 | `deal_context` | Overview, thesis, value creation, AI synthesis
4.1 | `property` | Physical asset: units, vintage, class, NRA, zoning, condition
4.2 | `ownership` | Current owner, acquisition terms, entity structure
4.3 | `rent_roll` | Unit/tenant lease detail (multifamily + commercial variants)
4.4 | `operating_statement` | T-12/T-3/YTD historical income & expense
4.5 | `noi_model` | Underwritten, normalized NOI
4.6 | `valuation` | Purchase price, cap rate, per-unit, exit assumptions
4.7 | `debt_structure` | Loan terms, LTV, DSCR, covenants
4.8 | `sources_uses` | Capital stack reconciliation
4.9 | `dcf` | Hold-period cash flows, exit, IRR, equity multiple
4.10 | `stress_tests` | Sensitivity scenarios (multi-variant)
4.11 | `market_analysis` | MSA/submarket fundamentals, comps
4.12 | `borrower_sponsor` | Sponsor strength, experience, guarantees
4.13 | `due_diligence` | Appraisal/PCA/ESA/zoning/survey status
4.14 | `risk_assessment` | Aggregate rating, key risks, recommendation
4.15 | `compliance` | OFAC, CRA, regulatory, policy flags
4.16 | `assumptions` | Assumptions registry — assumption sources & cascade record
4.17 | `validation` | Flags & validation summary
4.18 | `pipeline_log` | **Always last** — append-only execution audit
4.19 | `custom_calculations` | User-authored formulas (Protocol 3.0 Module profile)
4.20 | `custom_scenarios` | User-defined what-if scenarios
4.21 | `x_*` | Extension-section meta-spec (non-standard content namespace)
4.22 | `gaps` | Open data gaps blocking stage advancement / provisional defaults

> The exact field schema for each section is in the spec under its `§ 4.x`
> heading. The `examples/Parkview-Apts-Glendale-AZ.uwx.md` file is the canonical
> populated example. The display layer for these sections is
> `BUILTIN_VIEW_MODELS` in `starter-protocol.ts` (note: the view-model registry is a
> *rendering convenience* and is not 1:1 with the spec's section registry).

## Multi-variant sections

`rent_roll` (multifamily/commercial), `operating_statement` (t12/t3/ytd/…), and
`stress_tests` (one per scenario) can hold multiple variant blocks. In
`ParsedUWFile.sections`, a single-variant section maps `id → UWBlock`; a
multi-variant section maps `id → { variantId → UWBlock }`. Code distinguishing the
two checks for the presence of `'content'`/`'annotation'` on the entry (see
`getSection` / `getSectionVariant` in `parser.ts`).

## Update semantics: supersede vs. replace

- **Supersede** (append-only): the prior block stays inline marked
  `superseded: true`; a new block with `version+1` is appended. Used for
  agent/document-sourced writes.
- **Replace** (in place): the block is overwritten. Used for `manual` edits.

Which one applies is decided by `BUILTIN_EDIT_POLICIES` (`protocol.ts`) matching
the block's `_meta.provenance.source`. Full-record export retains supplied superseded blocks (RFC 0085). Analytical
views are separate from the full record.

## Cross-section consistency (CC-NN)

`UW_FORMAT_SPEC.md` §5.3 defines consistency checks the validator enforces;
their remediation copy lives in `BUILTIN_REMEDIATIONS` (`protocol.ts`). Examples:
CC-01 rent-roll GPR vs operating-statement GPR (3%), CC-02 stated LTV vs
`loan_amount / underwritten_value`, CC-03 senior loan across `sources_uses`,
`debt_structure` and `capital_stack` at each point in time (closing/stabilization, RFC 0098), CC-04 sources/uses imbalance, CC-05 each
loan income statement against matching reconstructed NOI or NCF (1% for
positive references, 500 currency units otherwise). See [07 — Data model reference](07-data-model-reference.md)
and [03 — Core library › validator](03-core-library.md) for the full code families
(CC / DQ / INT / POL / FV).


### Source-fact documents

RFC0129 adds the descriptive `loan-quote-v1`, `offering-memorandum-v1` and
`appraisal-abstract-v1` purposes. Their one `document_facts` block is not a deal
section. Three closed root schemas and the shared `document-fact-term` schema
pin the payload; [the library guide](../document-facts.md) explains source
inventory, nulls, explicit candidates and unsupported bindings. No financial
formula or automatic input adoption is added.
