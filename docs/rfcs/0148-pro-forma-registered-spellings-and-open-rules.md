---
rfc: 0148
title: Register pro-forma report spellings and clarify assessment rules
status: draft
author: UWMD maintainers
created: 2026-12-26
affects:
  - protocol-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0092
  - 0128
---

# RFC 0148: Register pro-forma report spellings and clarify assessment rules

**Draft.** No normative text, schema or implementation changes with this
document. **[M]** marks a maintainer decision, **[P]** a question of
underwriting practice.

The repository includes `uwmd_pro_forma_verify.py`, address resolution,
CLI routing and profile tests. The design questions below concern unresolved
report spellings and proposed rule amendments, not an absent verifier.

## Open before acceptance

- Review the proposal after factual cleanup; it is ready for a design vote, not accepted.
- Decide the explicit prerequisite amendments and registered output spellings, then synchronize contracts and controls.

## Summary

Write down, as closed lists, the strings a completed pro-forma report already
emits (origins, gap reasons, relationship and assertion reasons), and state
five rules in the words of the published behaviour: which malformed members
refuse, what a prerequisite is, what an excluded relationship inventories,
which unit each identity carries, and which members are reserved. No completed
report in the frozen corpus changes. One contradiction is shown with both
sides: a refusal code used as a reason.

## Motivation

`pro-forma-report.schema.json` types `origins`, every `reason` and every
finding `code` as any string. RFC 0092 names six reasons. The Protocol
appendix says "Malformed/absent claim ... refuses", while
`spec/diagnostics/registry.json` registers `invalid_row`,
`invalid_relationship` and `invalid_ledger` as findings of a completed report.
"Prerequisite" and "reserved metadata" are used and not defined. Two
implementers therefore produce reports that agree on every number and cannot
be compared by a machine.

The smallest documents below share one frame: currency `USD`, a
`cash_flow_series` of −100 on 2025-01-01 and +120 on 2026-01-01, and a `dcf`
block whose claim has `rows: []` unless shown. By hand: multiple 120 ÷ 100 =
1.2; total net and XNPV at a rate of 0 are −100 + 120 = 20.

| # | Smallest `dcf` content | Reading A | Reading B |
|---|---|---|---|
| A1 | any relationship | origin `/pro_forma/relationships/0` | `/relationships/0` |
| A2 | optional ledger member, no binding | gap `unbound_member` | `missing_binding` |
| A3 | required member, excluded | gap `required_member_excluded` | `required_exclusion` |
| A4 | `total_net`, unit `$`, no `currency` | `missing_or_mismatched_currency` | `currency_mismatch` |
| B1 | `rows: [7]` | completed, exit 1, finding `invalid_row`, one extra unverifiable assertion with reason `CALC-PRO-FORMA` | refused, `CALC-PRO-FORMA` |
| B2 | `relationships: [7]` | completed, exit 1, `invalid_relationship`, same extra assertion | refused |
| B3 | `ledger: 7` | completed, exit 1, `invalid_ledger` | refused |
| B4 | `rows: [{"address": {"section": "dcf"}}]` | completed, exit 1, **no finding**, extra assertion with reason `CALC-PRO-FORMA` | refused |
| C1 | `result: 20`, `rate: 0`, `xnpv` on `/result` with `rate` bound to `/rate` | `/result` unverifiable `blocked_dependency`; 0 verified, 2 unverifiable | `/result` verified; 1 verified, 1 unverifiable |
| D1 | `moic` on `/result`, plus an inapplicable `moic` whose target is `cash_flow_series` `/series/0/amount` | 1 verified, exit 0 | 1 verified, 1 unverifiable, exit 1 |
| E1 | `moic` with `unit: "sqft"` | unverifiable `unit_mismatch`, exit 1 | verified, exit 0 |
| E3 | `_notes_count: 3`, empty claim | one unverifiable assertion, exit 1 | no assertion, exit 0 |
| E4 | `a: 1`, two rows on `/a`, kinds `input` and `assumption` | unverifiable assertion, exit 1 | one input, exit 0 |

The columns illustrate competing readings. Current behavior can be checked
with `test_pro_forma_profile.py` and the frozen pro-forma cases; the table
does not certify agreement or support.

## Proposed change

| | Choice A — write down the published behaviour, with one correction (recommended) | Choice B — write down the published behaviour unchanged | Choice C — refuse every malformed member; prerequisites only where an identity names them |
|---|---|---|---|
| Spellings | closed lists below | same lists | same lists |
| B1–B4 | complete with a registered finding and a registered reason | complete; `CALC-PRO-FORMA` stays an assertion reason; B4 keeps no finding | refuse |
| C1 | bound numeric assertion blocks | same | does not block |
| Completed reports that change | none in state, count or exit; malformed-address reason strings | none | B1–B4 become refusals; C1, D1, E1, E3, E4 change counts or exit |
| Amends | RFC 0092 §6 prerequisite rule explicitly, preserving current reference results | same prerequisite amendment; retains the appendix conflict over `CALC-PRO-FORMA` | the registered findings `invalid_row`, `invalid_relationship`, `invalid_ledger`, which could never be emitted |

Choice A differs from B in one place, shown under "Malformed members".

### Exact wording, to follow the RFC0128 paragraphs of the Protocol appendix

**Origins.** "An origin is an RFC 6901 pointer into the content of the
selected `dcf` block, or `/frontmatter/conventions`. The forms are: the
pointer of an inventoried numeric member (`/result`); `/pro_forma`;
`/pro_forma/convention_registry`; `/pro_forma/conventions`;
`/pro_forma/timeline`; `/pro_forma/ledger`; `/pro_forma/rows/<i>`;
`/pro_forma/relationships/<i>`; `/pro_forma/relationships/<i>/inputs/<j>`;
`/pro_forma/relationships/<i>/native_prerequisite`; and
`/pro_forma/ledger/universe|bindings|exclusions/<i>`. Indexes are zero-based
and canonical decimal (`0` or a nonzero digit followed by digits). An
assertion for a leaf inventoried by the numeric `dcf` walk lists that leaf's
member pointer first, then declaration origins in authored order. A statement
introduced only by a declaration, including an external frontmatter target,
starts with its declaration origin; it does not prepend the external target's
pointer. For example a row addressing frontmatter
`/quick_metrics/purchase_price` has origins `["/pro_forma/rows/0"]`."

**Gap reasons (closed, first that applies).** "`unresolved_member`: the
event address does not resolve. `role_conflict`: the event is bound under a
role its universe entries do not declare. `conflicting_membership`: universe
entries or bindings for the event disagree. `required_member_excluded`: a
required member is named by an exclusion. `invalid_binding`: a binding exists
and is not admitted. `unbound_member`: no binding names the event."

**Assertion reasons (closed, plus typed codes).** "`relationship_not_claimed`,
`invalid_row_declaration`, `invalid_relationship`, `unresolved_target`, `unresolved_input`,
`ambiguous_family`, `ambiguous_context`, `period_context_mismatch`,
`unsupported_or_missing_convention`, `relationship_collision`; or the typed
resolution code (`CALC-RESOLVE-001`, `CALC-RESOLVE-002`) of the address."

**Relationship reasons (closed, plus typed codes).** "Profile reasons:
`invalid_relationship`, `unsupported_registry`, `unsupported_convention`,
`unresolved_target`, `identity_not_defined`, `blocked_dependency`,
`no_numeric_statement`, `missing_or_null_input`, `unsupported_input_role`,
`unsupported_selector`, `unsupported_or_missing_convention`, `unit_mismatch`,
`unit_or_currency_mismatch`, `missing_or_mismatched_currency`,
`currency_mismatch`, `self_reference`, `anchor_mismatch`,
`invalid_native_stack`, `ambiguous_native_stack`, `figure_binding_mismatch`,
`selector_context_mismatch`, `missing_selected_underwritten_value`,
`invalid_period_selection`, `period_context_mismatch`, `invalid_size_binding`,
`missing_or_unknown_ltv_basis`, `convention_contradiction`,
`loan_context_mismatch`, `denominator_binding_mismatch`. Otherwise the reason
is the registered code of the native procedure's first issue or refusal
(for example `REQ-02`, `REQ-06`, `CF-UNEVALUABLE`, `CF-METRIC-DISAGREES`,
`CS-SIZING-UNEVALUABLE`). A verified relationship carries no reason."

**Currency.** "For `total_net` and `xnpv`: a document with no
`currency_code` gives `REQ-02`; otherwise an absent or unequal relationship
`currency` gives `missing_or_mismatched_currency`. For `moic` and `xirr` a
supplied unequal `currency` gives `currency_mismatch` (RFC 0128). For
`net_cash_flow` a wrong unit or an absent or unequal `currency` gives
`unit_or_currency_mismatch`."

**Finding severity.** "A report finding is `error` or `indeterminate`.
`unrecognized_family` is `indeterminate` and has no exit effect; it is the
report form of the diagnostics registry's `info`." **[M]**

**Malformed members.** "For JSON claim admission, a request refuses with
`CALC-PRO-FORMA` when the claim is absent or not an object; `profile` is not
exactly `"pro-forma"`; `level` is not exactly `"L1"`; `convention_registry`
is absent or not a string; or `rows` or `relationships` is absent or not an
array. An unsupported string registry instead completes with the error
finding `unsupported_registry`, even with no rows. Source parsing, claim
selection and unreadable-file refusals retain their existing contracts.
Other malformed members within an admitted JSON claim complete as follows."

An address has exactly `section` (nonempty string), `variant` (string or
null), and `pointer` (string). Pointer syntax is RFC 6901: empty or starting
with `/`, with only `~0` and `~1` escapes; traversal of an array requires
canonical nonnegative safe-integer indexes. Shape errors and syntax errors
(including array-index syntax) use the same classification:

| Location | Finding and origin | Assertion reason | Report address |
|---|---|---|---|
| Nonobject row or malformed row address | `invalid_row`, at `/pro_forma/rows/<i>` | `invalid_row_declaration` | Synthetic declaration address |
| Nonobject relationship or malformed target address | `invalid_relationship`, at `/pro_forma/relationships/<i>` | `invalid_relationship` | Synthetic declaration address |
| Malformed input binding address | `invalid_relationship`, at `/pro_forma/relationships/<i>/inputs/<j>` | `invalid_relationship` on the target assertion; relationship is unverifiable `invalid_relationship` | Target address retained; no synthetic input assertion |

A synthetic declaration address uses the selected `dcf` section and variant,
with the declaration origin as its pointer. It keys one unverifiable
assertion by that origin, preserving existing inventory counts. Missing
relationships still add `relationship_not_claimed`. A well-formed address
that cannot resolve retains `CALC-RESOLVE-001` (member unavailable) or
`CALC-RESOLVE-002` (exact current section/variant unavailable); these are
resolution evidence, not malformed-declaration findings. A malformed ledger
(nonobject, unknown members or not three arrays) yields `invalid_ledger`
and no gap; individual entries follow the finding table below.

`CALC-PRO-FORMA` never appears as a reason in a completed report. Translate
it at every resolver catch that can reach a report: row/target inventory,
input-binding resolution, and identity evaluation. At identity evaluation,
use `invalid_relationship`; preserve original typed evidence separately.
Native selector lookup and ledger key lookup keep their existing unavailable
selection/gap behavior and must not copy a refusal into a reason. Counts,
verdicts and exits stay as today; malformed-address findings and reason tokens
are corrected. This includes `{section:"cash_flow_series"}` at an input and
`{section:"dcf",variant:null,pointer:"bad"}` at any of the three locations.

**Prerequisites — explicit amendment of RFC 0092 §6. [M]** Replace
"Required relationships/prerequisites come from the accepted identity
definition, never a producer opt-out" with:

> Required relationships come from the accepted identity definition, never
> a producer opt-out. Prerequisites include those that definition requires
> and, additionally, every bound input whose resolved physical address is
> held as a numeric assertion in the inventory. A statement classified as
> an input is not such an assertion. A section root bound as a structure is
> not a numeric statement. A locally verified relationship whose prerequisite
> is not verified is unverifiable `blocked_dependency`; its `local_state`
> remains `verified`. This generic dependency rule supplements, and never
> removes, identity-defined prerequisites.

This is an amendment, not a spelling registration or an implication of the
accepted sentence. It is recommended because it preserves the reference's
accepted results, including C1 (0 verified, 2 unverifiable, exit 1) and C2
(1 verified, 1 input, exit 0). Withdrawing the generic rule in favour of
identity-defined prerequisites alone would change C1's `/result` to verified.
No new arithmetic, prerequisite election or producer opt-out is introduced.

**Excluded relationships.** "A valid relationship with
`applicability.applicable: false` is reported in `exclusions` and evaluated
no further. A target introduced only by such relationships is not
inventoried. A target that is also a numeric `dcf` member, a row target or a
dictionary statement home stays inventoried, and without another
relationship is unverifiable with `relationship_not_claimed`."

**Units.** "`unit` is compared as an exact string with the identity's unit:
`$` for `total_net`, `xnpv`, `net_cash_flow`; `x` for `moic`, `coverage`,
`blended_coverage`; `%` for `xirr`, `debt_yield_through`, `ltc_through`,
`ltv_through`, `weighted_cost`, `final_occupancy_rate`, `ltv`; `sqft` for
`final_occupied_sf`. `%` is the unit token of a fraction (§VIII.5): RFC 0092's
word 'Fraction' names this token, and the value stays a fraction. Any other
string gives `unit_mismatch`. `declared_ledger_membership` has no unit."

**Reserved members and input labels.** "The inventory skips the block-root
members `_meta`, `_role`, `_overrides`, `_notes` and `pro_forma`, and any
member named `_meta` at any depth. Every other numeric member is inventoried,
whatever its name. A target is an input only when it is not a relationship
target or dictionary home, all its row declarations are admitted, its rows
carry exactly one distinct `kind`, that kind is `input` or `assumption`, and
its rows carry at most one family. An admitted row has only `address`,
optional `family` and optional `kind`, with a well-formed address and, if
present, a kind in `computed`, `input`, `assumption`. Resolution absence
(`CALC-RESOLVE-001` or `CALC-RESOLVE-002`) is permitted input evidence;
malformed declarations or addresses are not. Rows that disagree leave it an
assertion; no row wins. For example an extra `extra:true` on an input row
leaves its target an assertion with `invalid_row_declaration`."

### Worked documents

Expected results under Choice A; arithmetic outcomes are the hand figures
above.

| Doc | Expected |
|---|---|
| A4 | completed, exit 1; `total_net` unverifiable `missing_or_mismatched_currency` |
| B1 | completed, exit 1; `invalid_row` at `/pro_forma/rows/0`; zero verified; one assertion keyed `/pro_forma/rows/0`, reasons `invalid_row_declaration`, `relationship_not_claimed` |
| B2 | completed, exit 1; `invalid_relationship`; one assertion, reasons `invalid_relationship`, `relationship_not_claimed` |
| B3 | completed, exit 1; `invalid_ledger`; no assertion, no gap |
| B4 | as B1; the finding is new |
| B5 `rows: 7` | refused, `CALC-PRO-FORMA` |
| C1 | 0 verified, 2 unverifiable; `xnpv` state unverifiable, `local_state` verified, `blocked_dependency` |
| C2 (C1 plus the input row) | 1 verified, 1 input, exit 0 |
| D1 | 1 verified, 1 exclusion, exit 0 |
| D2 (the only relationship on `/result` is inapplicable) | `/result` unverifiable `relationship_not_claimed`, 1 exclusion, exit 1 |
| E1, E2 (`unit: "Multiple"`) | unverifiable `unit_mismatch` |
| E3 | `/_notes_count` unverifiable `relationship_not_claimed` |
| E4 | `/a` unverifiable, origins `/a`, `/pro_forma/rows/0`, `/pro_forma/rows/1`; 0 inputs |

### Rationale from the worked documents

B1 and B2 distinguish completed malformed-member findings from whole-claim
refusal. B4 applies the same reporting question to malformed addresses.
C1 makes the prerequisite amendment explicit. A4 separates currency reasons
by identity. Proposed spellings must remain distinct from the currently
registered native refusal codes until the complete decision is accepted.

## Scope of the proposal

Prelaunch 4.x; no compatibility layer. No document becomes invalid: under Choice A no
completed report in the corpus changes state, count or exit. Malformed-address shapes change reason tokens or gain findings with the
same counts and exit; declaration-only origins and input admission are unchanged.
Choice C would turn four completing shapes into refusals and move five
counts. Report schema changes are field-specific below; authored exclusion reasons
and native findings are not narrowed. These output corrections do not add a
source-document refusal or turn a clean completed result into a nonzero exit.

### Report schema fields

Every other field keeps its existing schema. Pointer fields use the RFC 6901
pattern `^(?:/(?:[^~/]|~[01])*)*$`, not a finite enumeration of literal paths;
declaration paths additionally follow the origin templates above.

| Schema field | Constraint |
|---|---|
| `assertions[].reasons[]` | Assertion-reason list above, including `invalid_relationship` and the two typed resolution codes |
| `relationships[].reason` | Relationship-reason list above or a code registered for the invoked native procedure's first issue/refusal; absent when verified; never `CALC-PRO-FORMA` |
| `gaps[].reason` | Closed gap-reason list above |
| `inputs[].reason` | Existing `input` or `assumption` enum |
| `exclusions[].reason` | Producer-authored nonempty string; no reason enum |
| `profile_claim_findings[].code` | Closed code column of the mapping below |
| `profile_claim_findings[].reason` | Reason paired with that code below, not a union of all other reason fields |
| `profile_claim_findings[].severity` | `indeterminate` for `unrecognized_family`; `error` for every other row |
| `assertions[].origins[]` | RFC 6901 pointer pattern and assertion origin ordering above |
| `relationships[].origins[]` | Relationship declaration origin template |
| `inputs[].origins[]` | RFC 6901 pointer pattern and inventory/declaration origin ordering above |
| `gaps[].origins[]` | Ledger universe/binding origin templates |
| `profile_claim_findings[].origins[]` | RFC 6901 pointer pattern; location named in the mapping below |
| `exclusions[].origin` | Relationship or ledger-exclusion origin template |
| `relationships[].findings[]` | Native procedure evidence, unchanged; do not apply profile-finding enums |
| `profile_claim_findings[].error` | Existing ProtocolError schema, unchanged |
| `validation[]` | Existing base validation objects, unchanged |
| `assertions[].address` | Existing address schema; malformed declarations use the synthetic address above |

| Finding code | Finding reason | Trigger/location |
|---|---|---|
| `invalid_claim_member` | `unknown_semantic_member` | Unknown claim member; `/pro_forma` |
| `unsupported_registry` | `unsupported_registry` | Unsupported string registry; `/pro_forma/convention_registry` |
| `invalid_convention` | `unsupported_convention` | Unsupported record or claim conventions; `/frontmatter/conventions` or `/pro_forma/conventions` |
| `invalid_timeline` | `invalid_timeline` | Present nonobject timeline; `/pro_forma/timeline` |
| `invalid_row` | `invalid_row` | Nonobject row or malformed row address; row origin |
| `invalid_relationship` | `invalid_relationship` | Nonobject relationship, malformed target or input address; declaration or binding origin as above |
| `invalid_ledger` | `invalid_ledger` | Ledger fails the closed object/three-array shape; `/pro_forma/ledger` |
| `invalid_ledger_member` | `invalid_ledger_member` | Universe entry fails closed `event`, string `role`, boolean `required` shape; universe origin |
| `out_of_universe_binding` | `out_of_universe_binding` | Binding fails closed `event`, `role`, optional `target` shape, has nonstring role, or event cannot resolve into the universe; binding origin |
| `invalid_exclusion` | `invalid_exclusion` | Ledger exclusion fails closed `event`, string `role`, nonempty string `reason` shape; exclusion origin |
| `unrecognized_family` | `unrecognized_family` | Unregistered row family; retained item origins |

Ledger entry admission and gap precedence remain the existing RFC 0128 rules;
this table registers their emitted spellings, without new ledger refusals.
In particular a binding's unresolved optional target remains gap evidence,
not a new operation refusal.

## Conformance impact

No frozen expectation moves. New `conformance/pro-forma/` cases for every row
of the worked table, each pinning origins, reasons and findings as well as
counts. Subset comparison stays; arrays stay length-sensitive.

## Reference implementation

Follow-up. **Reference:** replace the copied refusal code by
`invalid_row_declaration` at rows or `invalid_relationship` at targets/inputs;
add the `invalid_row`
finding for malformed row addresses and `invalid_relationship` findings for
malformed target/input addresses; cover every resolver catch listed above.
**Python:** review the existing `uwmd_pro_forma_verify.py`,
`uwmd_pro_forma_address.py`, CLI routing and tests for the proposed origin and
reason spellings, malformed-member completion, prerequisite, exclusion, unit
and input-admission behavior.
**Schemas:** apply the field-by-field constraints above in
`pro-forma-report.schema.json`. **Files
affected:** `pro-forma.ts`, the report schema, the Protocol appendix, the
diagnostics registry note, the existing Python modules and tests. **Test plan:**
the worked table and malformed shape/pointer/escape/array-index addresses at
rows, targets and inputs; wrong discriminators; external origins; extra row
members; schema-validate corrected B2 with `invalid_relationship` admitted
and arbitrary exclusion text retained; all frozen source subsets and clean
exit controls. Run against both implementations only once implemented; the manifest stays unclaimed until
RFC 0092's two support gates pass.

## Alternatives considered

Choices B and C above. A single generic reason (`unavailable`) with the
detail in `findings` was weighed: it would make reports comparable at once
and lose the distinction between a missing currency and a wrong unit.

## Maintainer decisions

- **[M]** Accept Choice A's complete spelling/field contract, malformed-address
  classification and explicit RFC 0092 prerequisite amendment as one proposal.
  This draft is ready for that decision; neither the schema nor implementation
  work is claimed complete.
- **[M]** Retain synthetic assertions, existing currency tokens, input admission,
  conflict handling and reserved-member behavior as specified; alternatives
  that alter counts or clean exits are withdrawn from the recommendation.

## Prior art

RFC 0092 (the bounded profile and its states), RFC 0128 (clarifications and
the nineteen comparison documents), RFC 0136 (assessment of shared targets),
Protocol §II.6a.3 (subset comparison of baselines).
