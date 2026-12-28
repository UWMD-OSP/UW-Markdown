---
rfc: 0149
title: Correct five small disagreements in the profile text and corpus
status: draft
author: UWMD maintainers
created: 2026-12-26
affects:
  - protocol-spec
  - conformance-corpus
depends_on:
  - 0078
  - 0088
  - 0092
  - 0129
---

# RFC 0149: Correct five small disagreements in the profile text and corpus

**Draft.** No normative text, schema or implementation changes with this
document. These are places where the Protocol disagrees with itself, with a
schema or with a fixture. None changes what a document means. They are
gathered here because each is too small for its own RFC and each cost an
independent implementer a wrong turn. **[M]** marks a maintainer decision.

## Open before acceptance

- Review the safe individual count, target and pinned-normal recommendations separately from the bundle.
- Defer fixture 07 to RFC 0147 and account for the recorded support evidence when revising item 5.

## Summary

1. The Protocol counts its optional profiles three ways: eight, seven, six.
2. § II.6a.4 lists nine case targets; the schema it says it mirrors lists
   eleven.
3. A portfolio fixture carries a package manifest that does not satisfy the
   package manifest schema.
4. § VIII.8.3 says normal draws are not exact in the tails; § VIII.5.2 pins
   the logarithm that made them inexact.
5. The Protocol says the reference manifest must not claim `pro-forma`; the
   reference manifest claims it.

Items 1 to 4 have a recommendation. Item 5 is a question.

## Motivation

Every figure below was read from the files by a script, not from memory.

### 1. Eight, seven or six profiles

| Place | Says |
|---|---|
| § 0.2 Abstract | "eight optional verification profiles" |
| § II.3 table | eight rows |
| § II.6 Self-certification | "one of the seven profiles" |
| Appendix B | "Verifier, with all six profiles" |
| `conformance/runner/vocabulary.json` | eight |

The same drift appears in three non-normative files: the architecture page
of the contributor wiki says seven, and the CLI package README and
`conformance/profiles/README.md` say six.

### 2. The target list

§ II.6a.4: "exactly one `target`: `reader`, `verifier`, `module`,
`integrity`, `representations`, `portfolio`, `sensitivity`, `stochastic`, or
`starter-products`. The closed vocabulary is mirrored by
`conformance-case.schema.json`". The schema's enumeration and the runner
vocabulary both add `pro-forma` and `document-facts`. A case with either
target is valid by the schema and outside the text's "closed vocabulary".

### 3. A fixture that breaks its own schema

`conformance/portfolio-relationships/07-package-projection/package-manifest.json`
spells its members `{ member_id, role, media_type, content_digest }` and its
links `{ link_id, type, from, to }`. `uw-deal-package-manifest.schema.json`
requires `id`, `path`, `role`, `media_type` and `sha256` on every member. The
fixture fails nine required-member checks, three per member. The projection
it tests reads only `links[].type`, `from` and `to`, so the test passes; an
implementer who validates the manifest before projecting it refuses the
fixture.

### 4. Normal tails

§ VIII.8.3: "`normal` … **Not exact in the tails** … both tails need `log`,
so two hosts may disagree in the last place there … Conformance therefore
compares … normal-derived results at a stated tolerance." § VIII.5.2 (RFC
0088) has since required every natural logarithm in a conforming procedure
to be the one pinned procedure, "an arbitrary host … log … is insufficient".
With the logarithm pinned, every step of the normal inverse is an exactly
specified binary64 operation. The frozen case
`stochastic/04-normal-is-not-bit-exact` still compares at a relative
tolerance of 1e-9. Of its 1,000 draws, 48 take a tail.

### 5. The pro-forma claim

The Protocol's pro-forma appendix: "The public reference manifest MUST keep
pro-forma and pro-forma-verify unclaimed until independent full-profile
agreement (#551) and actual declared-runtime CLI proof (#552) are complete."
The reference `manifest` output lists `pro-forma` among `profiles` and
`pro-forma-verify` among `capabilities`. The contributor support scope records completion and evidence. The wording
should identify that evidence without treating another implementation as
having met the same support conditions.

## Proposed change

| # | Choice A (recommended) | Choice B | Choice C |
|---|---|---|---|
| 1 | Say "eight" in § II.6 and Appendix B; the three non-normative files follow | Remove the count from prose and point to the § II.3 table | — |
| 2 | Add `pro-forma` and `document-facts` to the § II.6a.4 sentence | Replace the sentence's list by "the tiers, the § II.3 profiles and `starter-products`" so it cannot drift again | Remove the two targets from the schema: refuses cases that exist |
| 3 | Fixture 07: defers to RFC 0147 for manifest validity, projection and expectation | No independent fixture edit | Leave it pending |
| 4 | State that `normal` is exact under § VIII.5.2 and compare the case exactly; frozen figures unchanged | Keep the tolerance and say it is historical | Leave the text |
| 5 | not recommended here; see below | | |

For item 1 Choice A and item 2 Choice B can be taken together. Fixture 07
defers to RFC 0147 for its replacement manifest, links and expectation.

### Exact wording

**§ II.6, second paragraph.** "`reader`, `verifier`, one of the eight
profiles, or `starter-products`."

**Appendix B, first item.** "Verifier, with the profiles its manifest
declares (§ I.4)." This removes the count, so the appendix no longer needs
editing when a claim changes.

**§ II.6a.4, first sentence.** "Each generated portable case MUST carry
exactly one `target`: a tier (`reader`, `verifier`), one of the § II.3
profiles, or `starter-products`."

**§ VIII.8.3, table row and the two paragraphs after the table.**

> | `normal` | `mean`, `stddev` | **Exact**: arithmetic, `sqrt` and the pinned logarithm (§ VIII.5.2). |
>
> `normal` uses Acklam's rational inverse-CDF approximation (relative error
> about 1.15 × 10⁻⁹ against the true inverse). Its central region is
> arithmetic only; both tails call the logarithm, which § VIII.5.2 pins. Two
> conforming hosts therefore produce the same draw, bit for bit. The
> approximation error is a property of the procedure and is the same in
> every host. Conformance compares all three distributions exactly.

**Fixture 07** defers to RFC 0147. This draft prescribes no separate member,
link or `expected.json` edit.

**Case 04** keeps its directory, declaration and three frozen figures. Its
comparison marker changes from a tolerance to exact, and its description is
rewritten. This tightens the case; it does not loosen it.

### Item 5, as a question **[M]**

The contributor support scope records completion of #551 and #552 and
identifies the frozen independent and declared-runtime CLI evidence; see
[the support scope](https://github.com/UWMD-OSP/UW-Markdown/blob/main/docs/wiki/03-core-library.md#rfc-0092-support-scope).
The conditional sentence and the reference manifest therefore do not alone
establish a conflict. Reconcile the wording with that evidence and preserve
the independent-support requirement for other implementations. This draft
neither removes a claim nor certifies new support.

## Worked documents

| Doc | Today | Under the recommendation |
|---|---|---|
| A portable case with `"target": "pro-forma"` | valid by the schema, outside the § II.6a.4 list | valid by both |
| Fixture 07’s manifest checked against the manifest schema | nine missing required members | replacement manifest, links and expectation decided together in RFC 0147 |
| Case 04 summary (mean 598676.1329799998, median 600093.78, stddev 40681.18055811519) | passes at 1e-9 | passes exactly |

## Reproducible references

Compare the profile table in Protocol § II.3 with the target schema and
`conformance/runner/vocabulary.json`. Read fixture 07 with package validation
before considering projection; RFC 0147 owns its proposed replacement.
For normal sampling, compare the pinned procedure in Protocol § VIII.5.2,
RFC 0145’s worked procedure, and the frozen case 04 figures. Proposed exact
comparison remains a draft decision; this draft changes no baseline.

## Scope of the proposal

Prelaunch 4.x; no compatibility layer. No document, declaration, case or
manifest that is valid today becomes invalid under the recommendations.
Item 2 Choice C would refuse existing cases and is not recommended. Item 4
tightens one comparison: an implementation whose normal draws differ from
the pinned procedure in the last place passes today and would fail, which
§ VIII.5.2 already requires.

## Conformance impact

Fixture 07’s manifest, links and expectation defer together to RFC 0147.
Case 04’s proposed comparison becomes exact; its figures are untouched. The corpus README
sentence on stochastic exactness follows. No case is added or removed.

## Reference implementation

Follow-up. **Reference:** none for items 1 to 4; item 5 depends on the
answer. **Python:** none. **Files:** `spec/UW_PROTOCOL.md` §§ II.6, II.6a.4,
VIII.8.3, Appendix B and, for item 5, the pro-forma appendix;
fixture 07 files only through the separate RFC 0147 decision;
`conformance/stochastic/04-normal-is-not-bit-exact/expected.json`;
`conformance/README.md`; the wiki architecture page, the CLI package README
and `conformance/profiles/README.md`. **Test plan:** a text guard that the
§ II.3 table, the runner vocabulary and the schema enumeration agree, and
that no other sentence states a count; the corpus run with case 04 exact.

## Alternatives considered

In the table. Renaming case 04's directory was weighed and left out: the
directory name is the case's identity in the ownership index.

## Unresolved questions

- **[M]** Item 5: wording that accounts for the recorded support evidence.
- **[M]** Item 3: defer the complete fixture decision to RFC 0147.
- **[M]** Item 4: whether the case's directory name, which says "not bit
  exact", is kept.

## Prior art

RFC 0078 (tiers and profiles), RFC 0088 (pinned logarithm), RFC 0092 and
RFC 0129 (the seventh and eighth profiles), RFC 0018 (the package
manifest).
