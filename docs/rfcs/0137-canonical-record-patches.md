---
rfc: 0137
title: Canonicalize the full record and patch source spans
status: draft
author: UWMD maintainers
created: 2026-12-20
affects:
  - format-spec
  - protocol-spec
  - core-library
  - conformance-corpus
  - tooling
---

# RFC 0137: Canonicalize the full record and patch source spans

**Draft.** Milestone 1, core specification and arithmetic. Baseline: `main` at `6bafb5be`.

## Summary

Define canonical UW JSON as a deterministic encoding of the full Document Envelope, not a second deal schema. Keep source bytes alongside that model for editing. An agent MAY propose a guarded replacement of one lease input. Only a host that can prove the exact write set MAY commit it.

## Motivation

An importer needs one address for an annual rent in Markdown, JSON and a validation report. An analyst needs to see that changing one lease did not change the renewal assumption on the next row. A lender needs to distinguish a new forecast from an edited input with stale results. Comparing parsed objects alone cannot establish that comments or formatting survived.

`spec/UW_ENVELOPE.md` and `packages/uwmd-verify/src/envelope.ts` define the full model, including history and unknown members. `packages/uwmd-verify/src/uwjson.ts` serializes with indented `JSON.stringify`; `src/codecs.ts` in that package registers JSON, XML and CSV Bundle. `packages/uwmd-core/src/editor.ts` exposes `applyEdit` with section replacement, supersession and log operations. This proposal adds a narrower operation under `AGENTS.md` invariants 3 and 5, not permission to rewrite a document from a parsed snapshot.

## Proposed change

### One semantic representation

Amend Format §§2.1–2.2, Appendix D, `spec/UW_ENVELOPE.md` and Protocol §§I.5, V.13. Keep `.uwx.md` as the editable source when supplied. A Reader MUST project all physical occurrences using Envelope selection and history rules, including equal-valued duplicates. Retain frontmatter, annotation, complete content including `_meta`, optional block prose and all extras. Never flatten parallel variants, sort cash flows or promote historical blocks. The portable minimum, summary and spreadsheet are not full records.

The following illustrates the required root keys, not an admissible empty deal. Angle-bracket strings stand for declared versions, never package numbers.

```json
{
  "envelope_version":"3.0","format_version":"<format>",
  "frontmatter":{"uw_version":"<format>"},"sections":{},
  "pipeline_log":[],"custom_calculations":[],"custom_scenarios":[],
  "extensions":{},"superseded":{},"decimal_paths":[]
}
```

Require `format_version` to match the frontmatter declaration. Keep any Protocol selection distinct. Builtin values are blocks or variant maps; each block has `annotation`, `content` and optional `prose`. Extensions retain the closed `single/block` and `variants/blocks` wrappers of RFC 0089. For extensions, null, empty and literal `default` variant identities MUST remain distinct. Preserve the Envelope rule for current selection: the last physical active occurrence for an identity wins, not the largest revision. Keep displaced occurrences in event order. Reject duplicate decoded keys, collisions with reserved members, invalid Unicode and unaccounted occurrences before creating a writable view. Preserve unknown JSON values recursively at every open location, including outer and block extras. Unknown is not executable. A closed shape with an extra member fails admission rather than stripping it.

### Canonical bytes, not original bytes

Replace `uw-envelope-semantic` 2.0 outright with **`uw-envelope-semantic` 3.0**, Envelope version `3.0`. Serialize the complete admitted value as UTF-8, without a BOM, insignificant whitespace or final newline. Use RFC 8785 string escaping and recursive UTF-16 key order without Unicode normalization; preserve array order, booleans and null. Replace every numeric leaf, including annotation numbers, counts, extras and nested unknown fields, with its RFC 0135 canonical plain decimal **string**. `1.40` becomes `"1.40"`, `-0.00` becomes `"0.00"`. Add reserved root `decimal_paths`: sorted (UTF-16), unique RFC 0136 pointers to precisely these leaves. Thus a literal string `"1.40"` has no entry. Neither `decimal_paths` nor its children may be targeted. Reject unresolved, duplicate, noncanonical or nonstring entries/targets, unencoded JSON numbers and schema/type conflicts. Validate wire shape first, then restore typed decimals for logical validation. Require explicit token evidence or exact values with scales when constructing from objects (`REQ-06` on loss). Never guess from a native float.

Preserve supplied `generated_at`, `generator`, `semantic_digest` in transport; never synthesize them in canonicalization. For the semantic subject omit only those top-level members before building the index. Hash canonical bytes with SHA-256; render lowercase `sha256:<hex>`. Use that identical subject and version for Envelope digest, Protocol V.13 model signatures and receipt record identity. Update `UW_ENVELOPE.md`, `UW_PROTOCOL.md`, `UW_RECEIPT.md`, schema constants, negotiation, Node and browser signing/verification and Python together. No parallel float digest. Block, signed-field, payment and result commitments retain their distinct scopes; do not claim whole-record authentication from a narrower signature. This RFC changes receipt record identity only. Receipt result slots retain their schema-defined numeric representation and exact round-trip checks; decimal-string result transport is deferred.

Bump `UW_CSV_BUNDLE.md` and `UW_XML_MAPPING.md` to 3.0 (representations `3.0.0`, Envelope and canonicalization `3.0`). Both carry numeric leaves as strings. Append required `decimal_paths_json` after `empty_collections_json` in `document.csv`: RFC 4180 cell containing the canonical JSON pointer array (`[]` if empty), never in `extra_json`. XML namespace `https://uwmd.org/ns/document/3` carries `decimal_paths` as an ordered string array in the model. Retire Format’s opaque overflow exception (lines 4850–4851): RFC 0135 bounds apply even to unknown numbers. On Markdown export, write indexed decimals as numeric literals, quote numeric-looking strings and omit the transport index. Reproject and compare the entire semantic subject. Refuse unrepresentable outer extras; never hide them in prose.

Canonical JSON guarantees semantic reconstruction, not original YAML comments, key order, fence spelling or line endings. A lossless editor MUST retain original bytes and a private occurrence-to-token map. Neither belongs inside the semantic subject. Without the source, offer an explicitly new rendering, never an in-place patch.

### Patch transaction

Closed request (`<hex>` denotes 64 lowercase hex digits). `base` is SHA-256 of **raw source bytes**, including any admitted BOM, comments and original line endings. It is neither semantic digest nor permission. Hosts may resolve session handles to it before submission. Example for a variant map:

```json
{
  "patch_version":"1","base":"sha256:<hex>",
  "ops":[{
    "op":"replace_input",
    "path":"/sections/rent_roll/commercial/content/tenants/0/base_rent_annual",
    "row":{"lease_id":"L7"},"revision":3,
    "test":"120000.00","value":"126000.00","unit":"USD/year"
  }]
}
```

1. Resolve every RFC 0136 pointer on the immutable base. Forbid `annotation`, `content` and `prose` as variant names. For a direct commercial block omit `/commercial`, confirm the annotation separately. Require current occurrence, matching positive integer revision, schema type and `unit`, unique row at the specified index and affirmative section-policy authority. Decimal `test` and `value` MUST be canonical RFC 0135 strings; compare value **and scale** to the source token after exponent expansion. Write an unquoted numeric source token. Wrong unit returns `UNIT-01` and refuses. No-op if identical in value and scale.

   Add optional nonempty stable `lease_id` unique within the commercial roll; require it as the sole row selector when present. Otherwise require unique `tenant_id` across the block. Use unique `unit_id` for multifamily. Do not search another index or infer identity from rent. First allowlist: commercial `tenants[].base_rent_annual` plus only schema-registered scalar inputs with stable row keys. Refuse ID-less arrays (including escalation schedules and cash flows), frontmatter, IDs, history, `_meta`, results, unknown paths, overlapping operations, insertions and deletions. A later structural RFC must specify comment ownership.
2. Return a pure preview listing original half-open UTF-8 spans, replacement bytes, reasons and invalidated checks. Authorization for a scalar automatically co-authorizes **only mandatory host bookkeeping** as a separate manifest category: `last_modified`, fence `v`/`superseded`, `_meta` lifecycle, provenance, revision, required `content_hash`/`parent_hash` and mandatory append-only log evidence. The agent supplies none of these values. Apply `BUILTIN_EDIT_POLICIES` by existing source and authority, not requester name. For `supersede_on_edit` (including `agent/*` and `document/*` sources), mark the original superseded and insert one byte-cloned successor per block with fresh metadata and approved replacements. Preserve sibling tokens and indentation. Include lifecycle spans, insertion points and successor bytes; no unrelated edits. Refuse if policy cannot represent this transaction.
3. Freeze host-generated values in the preview. Require approval of that precise manifest. Splice disjoint spans in descending offset order, then reparse. Prove all untouched byte runs identical, including the suffix after a length-changing edit. Compare the projected semantic diff with the allowlist, check history and rerun structural validation. Preserve prior evidence but invalidate dependent results and signature status in the returned report; no automatic recalculation, signing or claim edits.
4. Atomically compare the live bytes with the snapshot and commit all or none. Reopen and verify against the approved candidate. A stale raw digest returns `PATCH-01`; ambiguous selection `PATCH-02`; policy, mapping or validation refusal `PATCH-03`. An explicit transaction must contain at least one operation. Use RFC 0136 closed params and `assessRecord` for validation. No retry by reformatting.

### Worked example and edge cases

For the example, only `120000.00` becomes `126000.00` in the financial input diff. A second tenant also paying `120000.00` keeps that exact token. A global replacement would change both. A YAML comment added after preview makes the request stale even though the canonical financial data still agree.

| Edge case | Required outcome |
|---|---|
| CRLF and multibyte prose before rent | Count bytes, preserve both |
| Same value, different scale in `test` | Refuse precondition |
| Escaped slash in extension key | Decode pointer once, preserve original key |
| Duplicate decoded member names | Reject before mapping |
| Unknown extension with dependent claim | Preserve; mark unsupported check unverifiable |
| Second operation fails | No first write or log append |
| Replacement equals original token | No-op, no timestamp churn |

## Compatibility analysis

Prelaunch 4.x, no old codec shim. Reader claims cover full-carrier semantics; Verifier claims additionally cover precise comparison. Lossless editing is a separately declared tool capability. Coordinate version declarations without moving packages to 5.0 before launch.

## Conformance impact

Extend `conformance/rfc-0089/cases.json` and reuse `conformance/rfc-0089/fixtures/complete-current.uwx.md`. Add `conformance/vectors/patch/` with original bytes, approved manifest, after bytes, canonical JSON and refusals. Pin a length-changing edit, history-only extension, stale comment, malicious extra collision and unrepresentable conversion. Require TypeScript and Python to agree on canonical bytes and replay boundaries. Exercise JSON/MCP round trips, scale-only changes, indistinguishable-looking numeric strings, exponent inputs, XML/CSV, signature and receipt digest parity, repeat tenants with distinct leases, ID-less rows, direct and variant paths, and mandatory supersession.

## Reference implementation

Expose `parseExactRecord`, `canonicalRecordBytes` and `projectWithSpans` from `@uwmd/verify`. Return immutable logical tree, exact decimal sidecar keyed by occurrence and pointer (lexeme, coefficient, scale), original bytes and token spans where available. Bind them to one snapshot; discard stale mappings. Update `parser.ts`, `carrier-values.ts`, `envelope.ts`, `uwjson.ts`, `uwxml.ts`, `uwcsv.ts`, `csv-mapping.ts`, `spec/schemas/uw-document-envelope.schema.json` and `implementations/python/uwmd_envelope.py`. Add `previewInputPatch` and `commitInputPatch` in `packages/uwmd-core/src/editor.ts`; never route them through whole-block pretty printing.

## Alternatives considered

JSON Merge Patch conflates deletion and null. Plain JSON Patch tests values but not source identity or edit authority. Embedding original Markdown in each JSON record creates two mutable authorities.

## Review disposition

Against merged RFCs 0135 and 0136: use `decimal-core-1` source grammar and
scale, including exponent expansion and signed zero. An out-of-budget token
prevents this exact commitment, not source admission or unrelated calculations.
Safe integer constructors denote scale zero; other native numbers without
source evidence refuse. Reuse `assessRecord` and registered PATCH/UNIT codes,
including their closed params, without creating validation warnings. Variant
segments follow the actual selected map; a direct block has no variant segment.
Keep issue #672 explicitly open: assessment `computed` and `stated` remain
numbers in this RFC. They are not record evidence and MUST NOT be used to
reconstruct scale. CHK-01 and exact result fields retain decimal strings.
The in-memory commit returns approved bytes; persistent hosts own the lock,
atomic swap and readback. No separate log entry is mandated for a scalar by
Protocol V.2; a host requiring an additional log must decline this capability
unless it can include that evidence in the approved transaction.

Adopt exact strings, one indexed commitment, raw-byte bases, optional lease identity and co-authorized host spans. No structural edits until scalar supersession is proven. Review identified precision loss, but `uwjson.ts:60` calls `readJSON` (`carrier-values.ts:72` converts to Number); `uwcsv.ts:61` delegates to `csv-mapping.ts:52–54` for JCS. Fix those shared boundaries rather than assuming each calls `JSON.parse`. A precondition failure is possible, not guaranteed across all transports.

## Prior art

RFC 0089 defines full occurrence accounting. IETF RFCs 6901 and 6902 provide addresses and conditional edits; neither promises source-byte preservation.

## Post-review amendment

Exact source admission rejects duplicate decoded frontmatter members, prototype
segments, and malformed fence revisions or lifecycle flags. `v` is a positive
base-ten integer without leading zeroes; `superseded` is `true` or `false`.
A null lease identifier is absent. Host stamps may insert omitted optional
provenance fields and the successor parent hash without rewriting siblings.

Protocol V.11 binds content, actor and time. The preview host cannot sign and
has no authority to discard signed evidence. For a change to a block carrying
`_meta.integrity.signature`, refuse with `PATCH-03` (`policy`) at that member;
a signing host must supersede and re-sign. A no-op creates no successor.

For receipts, check the resolved canonicalization name and version before
comparing digests (`RCP-10`), including when bytes match. For reserve accounts,
a null digest does not erase independent period findings: report `NUM-03`
with field and source evidence, as specified in Protocol §VIII.11.
