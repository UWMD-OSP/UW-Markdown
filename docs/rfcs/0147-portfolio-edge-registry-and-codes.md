---
rfc: 0147
title: State the portfolio edge registry and every PORT trigger in Part XV
status: draft
author: UWMD maintainers
created: 2026-12-26
affects:
  - protocol-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0015
  - 0018
---

# RFC 0147: State the portfolio edge registry and every PORT trigger in Part XV

**Draft.** Design proposal. No normative text, schema or implementation
changes with this document. **[M]** marks a maintainer decision. The result
shape and transport of portfolio validation are RFC 0146.

## Open before acceptance

- As owner of fixture 07, settle its valid replacement manifest, projection and expectation; RFC 0149 defers to this decision.
- Settle the explicit registry, projection, identity and diagnostic-order decisions against the existing host modules.

## Summary

Protocol Part XV sends a reader to a "§V registry" for edge types. Part V
holds no such table: the rows exist only in RFC 0018 §5 and in the reference
source, and the two shared rows of RFC 0018 read two ways. Five registered
codes, `PORT-001` to `PORT-005`, have no trigger anywhere. Put the registry
in Part XV with one row per type and layer and explicit `from` and `to`
sets, give every `PORT` code one sentence and a reporting order, and say
which package links project to entity edges.

## Motivation

The repository includes `uwmd_portfolio.py`, portfolio CLI routing and tests.
The following synthetic documents illustrate competing readings of the text,
not current host verdicts. Every profile carries `"portfolio_version": "1.0"`;
`prov` stands for `"provenance": [{"source": "s1"}]`. Reproduce current
behavior with `test_portfolio.py` and `run_profile_cases.py`.

| # | Document | Reference reading | Alternate reading |
|---|---|---|---|
| G1 | entities `[{"type":"loan"}]`, no edges | `PORT-005` | `PORT-006` |
| G2 | entities `[{"id":"","type":"loan"}]` | `PORT-005` | `PORT-006` |
| G3 | borrower `b`, property `p`; edge `{"type":"owns","from":"b","to":"p",prov}` with no `id` | `PORT-007` | `PORT-006` |
| G4 | same edge with `"id":"e1"` and `"from":""` | `PORT-008` | `PORT-007` |
| G5 | borrower `b`, loan `l`; edge `supports` `b` → `l` | accepted | `PORT-011` |
| G6 | document `d`, loan `l`; edge `guarantees` `d` → `l` | accepted | `PORT-011` |
| G7 | borrower `b`, document `d`; edge `guarantees` `b` → `d` | accepted | `PORT-011` |
| G8 | documents `d`, `e`; edge `guarantees` `d` → `e` | accepted | `PORT-011` twice |
| G9 | loan `l` only; edge `owns` `l` → `p` (`p` absent) | `PORT-008`, `PORT-011` | `PORT-008` |
| G10 | borrower `b`, loan `l`; edge `{"id":"b","type":"owns","from":"q","to":"l","provenance":[]}` | `006, 008, 009, 011` | `006, 009, 008` |
| G11 | package links `supports`, `abstracts`, `related_to` (corpus fixture 07) | projects `supports`, `related_to` | projects `supports` |
| G12 | package links `supports`, `guarantees` between documents, projected and wrapped as `document` entities | wrapped profile valid | `PORT-011` twice |

Causes, one per group:

- **G1–G3.** § XV.1 says an `id` "MUST be non-empty and unique
  (`PORT-006`)"; the reference reports a missing or empty id as the shape
  error of its item. The corpus has no case.
- **G5–G8.** RFC 0018 §5 prints `guarantees` as "guaranty doc → lease doc /
  borrower → loan" and `supports` as "evidence → any / document → entity",
  with provenance "required / manifest". The provenance cell lists the entity
  layer first; the endpoint cell of `guarantees` lists it second. The
  reference holds one row per type and takes the union of both layers'
  endpoints.
- **G4, G9, G10.** No text orders the checks or says whether one endpoint's
  fault hides the other's.
- **G11, G12.** RFC 0018 says a host "MAY project member links"; it does not
  say which. `related_to` is an entity-only type, so the package rule
  `PKG-017` refuses the link fixture 07 projects.

## Proposed change

| | Choice A — write down what the reference accepts (recommended) | Choice B — narrow entity rows | Choice C — keep the pointer, fix RFC 0018 only |
|---|---|---|---|
| `guarantees`, entity layer | `{borrower, document}` → `{loan, document}` | `{borrower}` → `{loan}` | undefined in the Protocol |
| `supports`, entity layer | any → any | `{document}` → any | undefined in the Protocol |
| Missing or empty id | `PORT-005` (entity), `PORT-007` (edge) | `PORT-006`, as § XV.1 reads today | as today |
| Profiles valid today that become invalid | none | G5–G8, and every projected `guarantees` edge (G12) | none |
| Published corpus results that move | fixture 07 only, see below | fixture 07, plus new refusals | none |

Choice B is what RFC 0018's cell most plainly says for `guarantees`, and
Choice A contradicts that reading; both are shown for that reason. **[M]**
Choice A is recommended on one argument the worked examples illustrate: a
projected package link relates two documents, so under Choice B the
projection the same RFC defines produces an edge its own registry refuses
(G12).

### Exact wording: § XV.2, second bullet, and new § XV.5

Replace "Edge types come from the §V registry, not from this section" with
"Edge types come from the registry in § XV.5", and add:

> **XV.5 Edge registry.** One registry, two layers. The entity layer relates
> entities of a portfolio profile; the member layer relates members of a deal
> package. A type with a row on a layer is *valid* on that layer. A type with
> no row at all is an extension type: preserved, reportable as uninterpreted,
> never refused.
>
> | Type | Layer | `from` | `to` | Provenance |
> |---|---|---|---|---|
> | `owns` | entity | `borrower` | `property` | required |
> | `borrows_against` | entity | `borrower` | `property` | required |
> | `secures` | entity | `property` | `loan` | required |
> | `related_to` | entity | any | any | required |
> | `guarantees` | entity | `borrower`, `document` | `loan`, `document` | required |
> | `supports` | entity | any | any | required |
> | `abstracts` | member | UW document | source evidence | manifest |
> | `amends` | member | document | document | manifest |
> | `supersedes` | member | document | document | manifest |
> | `contributes_to` | member | document | underwriting document | manifest |
> | `guarantees` | member | document | document | manifest |
> | `supports` | member | any | any | manifest |
>
> Entity-layer `from` and `to` are sets of the five registered entity types.
> An endpoint is checked only when it resolves and its entity type is
> registered. On the member layer every endpoint kind is admitted; the endpoint
> labels in the table describe intended uses, not validation constraints.
> Package validation still checks member resolution and layer validity.

This explicitly amends RFC 0018 §5's statement that every edge type declares
"the endpoint kinds it accepts": member-layer kind labels impose no endpoint
restriction. **[M]** This supersedes the restrictive reading, including
`abstracts` as UW document → source evidence. A current-shape package with
an `abstracts` link between two `underwriting` members passes today's
validator; enforcing that reading would newly refuse it. Choice A preserves
that acceptance and requires no mapping from member roles to endpoint kinds.

### Exact wording: § XV.1, id rule, and new § XV.6

Replace the second bullet's first sentence with "Each entity and edge `id`
MUST be unique within the profile, entities and edges sharing one namespace
(`PORT-006`); a missing or empty `id` is the shape error of its item
(`PORT-005`, `PORT-007`)." Then add:

> **XV.6 Refusals.** Report every refusal that applies, in this order.
>
> | Code | Trigger |
> |---|---|
> | `PORT-001` | The profile is not a JSON object. Nothing else is reported. |
> | `PORT-002` | `portfolio_version` is not the string `"1.0"`. |
> | `PORT-003` | `entities` is absent or not an array. |
> | `PORT-004` | `edges` is absent or not an array. |
> | `PORT-005` | An entity is not an object, or its `id` or `type` is absent, not a string, or empty. |
> | `PORT-006` | An item that passes its shape check has an `id` already reserved by an earlier shape-admitted entity or edge. |
> | `PORT-007` | An edge is not an object; its `id` or `type` is absent, not a string, or empty; or its `from` or `to` is not a string. |
> | `PORT-008` | `from` or `to` is a string, the empty string included, that names no admitted entity. |
> | `PORT-009` | `provenance` is absent, not an array or empty; or an entry is not an object with a non-empty string `source` (once per entry). |
> | `PORT-010` | The edge type has a member-layer row and no entity-layer row. |
> | `PORT-011` | The edge type has an entity-layer row and a resolved endpoint of a registered entity type is outside that row's set (once per endpoint). |
>
> 1. `PORT-002`, `PORT-003`, `PORT-004`. If `PORT-003` or `PORT-004` was
>    reported, stop.
> 2. Entities in array order: `PORT-005`, otherwise `PORT-006`. An entity
>    that receives either is not admitted: it resolves no endpoint, and the
>    first admitted entity of an id fixes that id's type.
>    Only an item that passes its shape check reserves its id; a duplicate
>    does not replace the reservation. For example, entities
>    `[{"id":"x"}, {"id":"x","type":"loan"}]`
>    report only `PORT-005`; the second entity reserves `x`.
> 3. Edges in array order. `PORT-007` ends that edge. Otherwise `PORT-006`;
>    `PORT-008` for `from`, then `to`; `PORT-009`; then `PORT-010`, or
>    `PORT-011` for `from`, then `to`. Each endpoint is checked on its own:
>    an unresolved `to` does not hide a wrong `from`.

### Exact wording: projection (new § XV.7) **[M]**

> **XV.7 Projection from a package.** Projection is defined for a manifest
> that passes package validation. Projection remains caller-invoked: a host
> MAY project member links, and nothing may project them implicitly (RFC 0018).
> A requested projection first applies `assertUWDealPackageManifest`: on an
> invalid manifest it throws `UWPackageError`, with the first package error's
> code and all package messages joined by `; `, and returns no edges.
> This is a failure, distinguishable from the successful empty array `[]`
> for a valid manifest with no projectable links.
> A link is projected when its type has an entity-layer row; with the
> registry above those are `guarantees` and `supports`. Links are taken in
> manifest order. Each projected edge keeps the link's `type`, `from` and
> `to`, and carries one provenance entry whose `source` is the `package_id`
> and whose `locator` is `from`, a space, U+2192, a space, `to`. Wrapped into
> a profile, the edges take the ids `<prefix>:<n>`, `n` from 1, with the
> prefix `edge` unless the caller gives another.

For a valid manifest this is exactly what the reference does today, and also
what "a type registered on both layers" gives: the two present readings
differ only on a link `PKG-017` already refuses. The alternative, with no
validity condition, keeps fixture 07 as it is and leaves the Protocol
projecting a link another of its rules calls invalid.

### `deal_id` equality: a question, not a rule **[M]**

§ XV.1 says a `property` or `deal` entity's `deal_id` "MUST exactly equal
the referenced deal's canonical frontmatter `deal_id` when the deal is
available". The entity states nothing but the `deal_id` itself, so there is
no second value to compare, and no operation receives a deal. Example:
`{"id":"p","type":"property","deal_id":"deal-0001"}` beside a record whose
frontmatter says `deal_id: deal-0002`. Neither implementation can say
whether that record is "the referenced deal". This draft does not choose.
The candidates are: state it as a producer obligation that sidecar
validation does not check; or add an operation that takes supplied records
and reports each `deal_id` no supplied record carries, which is resolution,
not equality, and would need a code.

### Worked documents

Expected under proposed Choice A; acceptance and implementation remain open.

| Doc | Expected |
|---|---|
| not an object (`[]`) | `PORT-001` |
| `{"portfolio_version":"2.0"}` | `PORT-002`, `PORT-003`, `PORT-004` |
| G1, G2 | `PORT-005` |
| two entities with id `l` | `PORT-006` |
| G3 | `PORT-007` |
| G4 | `PORT-008` |
| G5, G6, G7, G8 | valid |
| property `p`, loan `l`; `guarantees` `p` → `l` | `PORT-011` |
| G9 | `PORT-008`, `PORT-011` |
| G10 | `PORT-006`, `PORT-008`, `PORT-009`, `PORT-011` |
| `owns` from a borrower to an extension entity type | valid |
| G12 | projects `supports`, `guarantees` as `edge:1`, `edge:2`; wrapped profile valid |
| G11 | not projected: original fixture 07 has sixteen package errors, beginning `PKG-007` and ending `PKG-017`; the otherwise-valid refusal below has only `PKG-017` |

### Rationale from the worked documents

G12 requires a projected edge to remain valid when wrapped in the entity
layer. Fixture 07 contains an entity-only `related_to` link that package
validation refuses, along with member-shape and endpoint-resolution defects.
The replacement below separates a valid projection input from an isolated
refusal case. This draft owns the fixture 07 proposal; no fixture changes
are authorized while the draft remains unaccepted.

## Scope of the proposal

Prelaunch 4.x; no compatibility layer. Under Choice A no profile and no
package that the reference accepts today becomes invalid, and no code the
reference reports today changes. `uw-portfolio-profile.schema.json` is
unchanged: it already requires non-empty `from` and `to`, which is stricter
than `PORT-008` on G4 and remains a schema matter. Choice B would refuse
G5–G8 and every profile built from a projected `guarantees` link.

### Replacement manifest and isolated refusal

The proposed positive replacement for fixture 07 uses these current-shape
members (the repeated hex digits are synthetic digest values):

```json
{
  "package_version": "1.0", "package_id": "pkg-example",
  "members": [
    {"id":"deal","path":"deal.uwx.md","role":"underwriting","media_type":"text/markdown","sha256":"sha256:aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa"},
    {"id":"lease","path":"lease.pdf","role":"source_evidence","media_type":"application/pdf","sha256":"sha256:bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb"},
    {"id":"note","path":"note.md","role":"source_note","media_type":"text/markdown","sha256":"sha256:cccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccccc"}
  ],
  "links": [
    {"type":"supports","from":"lease","to":"deal"},
    {"type":"abstracts","from":"note","to":"lease"},
    {"type":"guarantees","from":"note","to":"deal"}
  ]
}
```

It validates and projects `supports`, `guarantees` (G12). The separate refusal
case adds only `{"type":"related_to","from":"note","to":"deal"}` to that
manifest and expects exactly `PKG-017`. The original fixture's `member_id`
and `content_digest`, missing `id`, `path`, `sha256`, and unresolved endpoints
must not be carried into either new fixture.

## Conformance impact

No existing profile case moves. New cases: G1–G10, the `PORT-001` to
`PORT-004` documents, and G12. Fixture 07 is the one published file that
moves under § XV.7: its manifest has sixteen errors, including a link the
package rule refuses, so it is replaced by a valid manifest with the G12
expectation; an otherwise-valid variant becomes the isolated refusal case
above. **[M]** The existing cases check only that
each expected code is present; the new ones compare the ordered list.

## Reference implementation

Follow-up. **Files affected:** `protocol.ts` (the registry as per-layer
rows; lookups unchanged in result), `portfolio.ts` and `deal-package.ts`
comments, the projection’s validity condition and Protocol Part XV.
The existing Python `uwmd_portfolio.py`, CLI routing and tests require review
against the proposed per-layer rows, diagnostic order and projection contract;
package-manifest validation remains separate work.
**API surface:** none new. **Test plan:** the worked documents
in both hosts, ordered.

## Alternatives considered

Choices B and C are in the table. Renaming the shared types apart
(`guarantees` and a member-layer `guaranty_for`) was weighed and set aside:
RFC 0018 §5 rejects it, and it would invalidate documents.

## Unresolved questions

- **[M]** Choice A or B for the entity rows of `guarantees` and `supports`.
- **[M]** `PORT-005`/`PORT-007` or `PORT-006` for a missing or empty id.
- **[M]** Whether projection requires a valid manifest, and whether fixture
  07 is replaced or kept as a library-level pin.
- **[M]** The `deal_id` sentence above.
- **[M]** Approve the explicit RFC 0018 member-endpoint amendment above;
  role constraints are not recommended because they narrow current acceptance.
- **[M]** No typed entity row names `deal`: a deal can be an endpoint only
  of `related_to` and `supports`. Whether that is intended is not stated.
- **[M]** Whether the `locator` spelling is pinned or only the `source`.

## Prior art

RFC 0015 (portfolio sidecars), RFC 0018 §5 (one registry, two layers),
RFC 0146 (the order of the § VIII.7.4 and § VIII.8.5 refusal tables, and
the validation result shape).
