---
rfc: 0150
title: Give a market-data document an envelope identity
status: draft
author: UWMD maintainers
created: 2026-12-26
affects:
  - protocol-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0022
  - 0089
  - 0137
---

# RFC 0150: Give a market-data document an envelope identity

**Draft.** Design proposal. No normative text, schema or implementation
changes with this document. **[M]** marks a maintainer decision.

## Summary

The document envelope requires `deal_id` and `deal_name` in frontmatter.
RFC 0022 says a market-data document has no `deal_id` and refuses one that
carries it (`MD-005`). So a document can satisfy one rule or the other, never
both, and no valid market-data document can be written as UW JSON, UW XML or
a CSV bundle. Admit a second frontmatter identity in the envelope, selected
by `document_profile`, as a pure widening of what the carrier accepts.

## Motivation

Two rules, both in force:

- `uw-document-envelope.schema.json`: `frontmatter.required` is
  `["uw_version", "deal_id", "deal_name"]`.
- RFC 0022 § 1 and `uw-market-data.schema.json`: "A market-data document has
  no `deal_id`"; the schema declares `deal_id` as `{"not": {}}`; the validator
  returns `MD-005`.

RFC 0022 also says "a market-data document is a package member like any
other" and that existing "documents, envelopes, packages, and receipts remain
valid". `UW_ENVELOPE.md` names no profile and no exception.

### Smallest documents

M1, a valid market-data document (block metadata complete, omitted here):

```yaml
uw_version: "3.0"
document_profile: market-data-v1
document_id: md:example-metro:2026-Q2
as_of: "2026-06-30"
provider: Example Research LLC
geo: Example Metro
```

with one `market_observations` block holding one observation. M2 is M1 plus
`deal_id: md-example-metro-2026-q2` and `deal_name: Example Metro observations`.

### Reproducible carrier boundary

Source projection and carrier admission are separate operations. See
`packages/uwmd-verify/src/envelope.ts`, `implementations/python/uwmd_envelope.py`
and their tests. A receipt can pin a semantic digest without establishing
that a representation carrier admits the document. Market-data profile
validity is a further check: no independent market-data profile result is
claimed here. M1 and M2 are synthetic examples of the carrier alternatives.

## Proposed change

| | Choice A — a second identity for the profile (recommended) | Choice B — market data is outside the envelope | Choice C — market data carries a `deal_id` |
|---|---|---|---|
| Rule | carrier frontmatter needs the deal pair, **or** `document_profile: market-data-v1` with a string `document_id` | representations are defined for deal records only; a market-data source is refused with a typed code | repeal the `MD-005` rule; a market-data document states a `deal_id` and `deal_name` |
| Makes impossible | nothing that is admitted today | a market-data member in a JSON, XML or CSV package; a lake or batch row for an observation set | telling an observation set from an underwriting record by its identity; RFC 0022's own stated reason for `MD-005` |
| Documents valid today that become invalid | none | none | none, but every consumer keyed on `deal_id` now receives non-deals |
| Published results that move | none; M1 changes from refused to admitted | none; the refusal gains a code | `market-data/reject/carries-deal-id` reverses |

### Choice A in full

**Rule.** The envelope's frontmatter satisfies at least one admission alternative:

1. *Deal record*: string `deal_id` and string `deal_name` (today's rule).
2. *Market data*: `document_profile` equal to `market-data-v1` and a string
   `document_id`.

A carrier that satisfies neither is refused as today. The carrier does not
apply the market-data profile's own rules: `as_of`, `provider`, `geo`, the
observations and `MD-005` stay with the profile check. This keeps the change
a widening.

**Identity member.** The document's identity is `document_id` when
`document_profile` is `market-data-v1` and `document_id` is a string;
otherwise `deal_id`.

**CSV bundle.** `document.csv` keeps its columns. `deal_id_json` and
`deal_name_json` hold the JSON text `null` when the member is absent, and the
decoder's echo check treats `null` as "absent in `frontmatter.csv`". A string
member is echoed as today. `frontmatter.csv` remains the complete frontmatter.

**UW XML.** The mapping carries frontmatter generically and names no
identity member; only schema admission changes.

**Existing guards and follow-up.** The carrier schema currently requires the
deal pair; the market-data profile independently refuses a stated `deal_id`
with `MD-005`. Neither is a general Lite or binding profile guard.
`projectUWEnvelopeToLite(M1)` currently succeeds with a lossy, empty
summary after its existing rule-set check. Deal-bound binding operations
check a matching `deal_id`, so M2 is not refused merely for its profile.
These behaviors are retained: this draft adds no market-data-specific Lite
or binding refusal. Receipts, semantic digests and `MD-001`–`MD-019` stay
unchanged.

Implementation must add carrier admission/type discrimination wherever a
consumer currently assumes the deal pair exists; it must not infer a deal
pair for M1 or add a profile refusal for M2/C4. Existing `assertDealIdentity` checks stay at deal-addressed operations,
with `BINDING_DEAL_ID_MISMATCH` on absent or unequal `deal_id`. Tests must retain
M1's Lite projection and M2's matching-deal-id binding behavior; stricter
profile guards would require a separate proposal and are not recommended
here because they could reject accepted inputs.

### Exact wording

`spec/UW_ENVELOPE.md`, new paragraph after "Model and current extensions":

> **Frontmatter identity.** Carrier frontmatter states `uw_version` and
> satisfies at least one admission alternative: string `deal_id` and string
> `deal_name`, or
> `document_profile` equal to `market-data-v1` together with a string
> `document_id` (RFC 0022). Both alternatives may hold. The identity member
> is `document_id` when the market-data alternative holds, including when
> both hold; otherwise it is `deal_id`. Carrier admission
> does not apply a profile's own rules; a market-data document is checked
> against `uw-market-data.schema.json` separately, including its refusal of
> `deal_id`.

`uw-document-envelope.schema.json`, `frontmatter`: replace
`"required": ["uw_version", "deal_id", "deal_name"]` with

```json
"required": ["uw_version"],
"anyOf": [
  { "required": ["deal_id", "deal_name"] },
  { "required": ["document_profile", "document_id"],
    "properties": { "document_profile": { "const": "market-data-v1" },
                    "document_id": { "type": "string" } } }
]
```

`spec/UW_CSV_BUNDLE.md`, `document.csv`:

> `deal_id_json` and `deal_name_json` echo the frontmatter members as JSON
> text. When the member is absent the cell is `null`; a decoder accepts
> `null` only when `frontmatter.csv` has no such member.

### Carrier examples under Choice A

These are expected outcomes under the proposed alternative, not runtime
claims. C4 explains why the carrier rule is additive; C3 and C4 keep carrier
admission separate from profile validity.

| Case | Today | Proposed | Identity | Profile check |
|---|---|---|---|---|
| C1 deal record | admitted | admitted | `deal_id` | not market data |
| C2 M1 | refused | admitted | `document_id` | accepted |
| C3 M2 | admitted | admitted | `document_id` | `MD-005` |
| C4 M2 without `document_id` | admitted | admitted | `deal_id` | `MD-002` |
| C5 M1 without `document_id` | refused | refused | none | `MD-002` |
| C6 M1 without `document_profile` | refused | refused | none | not market data |
| C7 `deal_id` without `deal_name` | refused | refused | — | not market data |
| C8 M1 with numeric `document_id` | refused | refused | none | `MD-002` |


## Scope of the proposal

Prelaunch 4.x; no compatibility layer. No document, envelope or bundle that
is valid today becomes invalid. Documents refused today that become
admitted: market-data sources with complete block metadata. Reader tier:
carrier admission. Verifier tier: nothing. The envelope version stays `3.0`
if maintainers treat a widening as compatible. **[M]**

## Conformance impact

New representation cases: M1 round-trips through UW JSON, UW XML and the CSV
bundle with one semantic digest; C5–C8 stay refused; C3 is admitted by the
carrier and refused by the profile; C4 explicitly stays carrier-admitted with
`deal_id` identity despite its profile refusal. Pin existing M1 Lite projection
and M2 matching-deal-id binding behavior as separate consumer controls.
No existing case changes; the frozen
`market-data` fixtures are not edited.

## Reference implementation

Follow-up. **Reference:** the frontmatter clause of the generated carrier
schema data, the CSV echo cells and their decode check, and the public
`UWDocumentEnvelope.frontmatter` type, currently `UWFrontmatter` with a
required deal pair. Introduce a carrier frontmatter type representing the
union of the deal-pair and market-data alternatives (both may hold), retaining
all other existing member constraints. Update public exports and audit
carrier decoders, Lite projection, bindings, batch/lake and render consumers
for safe narrowing before accessing deal-only members. Do not weaken the
required deal pair of deal-specific `UWFrontmatter`.
**Python:** widen `uwmd_envelope.py`'s `frontmatter shape` condition and the
two CSV cells; implement a new `uwmd_market_data.py` profile-validator module and tests
before claiming independent market-data profile results. **Guards:** retain
the existing rule-set and deal-id checks; add safe carrier-alternative handling,
not new profile exclusions. **Corpus:** the new cases above, including C4.
**API surface:** no new operations; the exported carrier frontmatter type changes.
**Test plan:** the eight cases in both hosts, then byte comparison of the
three representations of M1.

## Alternatives considered

Choices B and C are in the table. A synthetic `deal_id` derived from
`document_id` at projection was also weighed: the envelope would then state
a member the source does not, and the semantic digest of a document would
differ from the digest of its own source.

## Unresolved questions

- **[M]** Whether the second identity should name `market-data-v1` only, or
  any registered non-deal profile that states `document_id`. Example: a
  source-fact document (RFC 0129) that states no `deal_id` fails today's
  carrier rule and would still fail it under this draft.
- **[M]** Approve both-admitted-alternatives and `document_id` precedence;
  refusing `deal_id` for C3 is withdrawn because it would narrow acceptance.
- **[M]** Whether the envelope version moves for a widening.
- **[M]** Whether `deal_name` has a market-data counterpart for display, or
  consumers use `provider` and `geo`.

## Prior art

RFC 0018 (profiles and package membership), RFC 0022 (the market-data
profile and `MD-005`), RFC 0089 and RFC 0137 (the envelope and its semantic
identity).
