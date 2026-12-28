---
rfc: 0140
title: Admit zero base rent and refuse negative base rent
status: draft
author: UWMD maintainers
created: 2026-12-26
affects:
  - format-spec
  - protocol-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0055
  - 0100
  - 0132
---

# RFC 0140: Admit zero base rent and refuse negative base rent

**Draft.** Design proposal for issue #675. No normative text, schema or
implementation changes with this document. **[M]** marks a maintainer
decision. Underwriting practice choices remain proposals; their rationale and public
sources appear under "Proposed practice choices".

## Open before acceptance

- Complete the field and type rules and settle the old field spellings.
- Define the scope of rent basis and each new measure before accepting the expanded proposal.

## Summary

State one rule for a commercial tenant's base rent: it is a nonnegative
magnitude. Zero is a stated fact and stays in the roll; a negative value is
refused with the existing `SIZE-01`. A payment from landlord to tenant is a
different, signed line and never a negative rent.

## Motivation

The contract is uneven today:

- An escalation step's `base_rent_annual` MUST be finite and nonnegative
  (`LSE-01`, Format § 4.3; `lease-escalation-schedule.schema.json`,
  `minimum: 0`).
- The tenant's own `rent_roll.tenants[].base_rent_annual` and
  `base_rent_per_sqft` are in no rule. The § 5.5 size contract table (RFC
  0100) is closed and lists `tenants[].rent_psf`, `units[].monthly_rent` and
  `units[].market_rent`, not the two names the § 4.3 commercial template
  uses. A negative tenant rent raises no finding.
- RFC 0132 already says "An explicitly occupied zero-rent suite is physically
  occupied", so zero is meant to be a fact, yet nothing says so for the rent
  field itself, and a reader that treats "rent > 0" as "has a lease" drops
  the tenant from rent-weighted measures without a finding.

## Proposed change

| | Choice A — nonnegative, zero admitted (recommended) | Choice B — signed base rent | Choice C — strictly positive |
|---|---|---|---|
| Zero | stated fact | stated fact | refused |
| Negative | `SIZE-01` | admitted, means landlord pays tenant | `SIZE-01` |
| Makes impossible | stating a landlord-to-tenant payment in the rent field | using sign as a typing guard; rent-weighted averages with a meaningful weight; a nonnegative per-area rent; RFC 0100's "rents are ≥ 0" | a free-rent period, a percentage-rent-only lease, an owner-occupied suite, the RFC 0132 zero-rent occupied suite; agreement with `LSE-01`, which admits a zero step |

### Choice A in full

1. Add to the Format § 5.5 table, kind *rent*:
   `rent_roll.tenants[].base_rent_annual`,
   `rent_roll.tenants[].base_rent_per_sqft`,
   `rent_roll.in_place_rent_annual`, `rent_roll.in_place_rent_monthly`,
   `rent_roll.in_place_rent_per_sqft`, `rent_roll.market_rent_per_sqft`.
   This is RFC 0100's own route ("fields … that later prove to be sizes join
   it by a table change"). No field is added or renamed:

   ```json
   { "suite": "200", "status": "occupied", "nra_sqft": 5000,
     "base_rent_annual": 0, "base_rent_per_sqft": 0 }
   ```

2. **Zero is not absence.** A stated zero is a tenant with a rent of zero.
   `null` or an absent member is an unstated rent. No reader may treat the
   two alike, drop a zero-rent tenant from a count, an occupied area or a
   lease-expiry measure, or fill a zero from a later escalation step.
3. **Negative is refused** with `SIZE-01` at the field; an escalation step
   keeps `LSE-01`. Nothing is clamped or flipped.
4. **Sign is read from the source token.** A value is negative when its
   decimal token has a minus sign and a nonzero digit. `-0`, `-0.0`, `0e5`
   and `-0e-2` are zero. A token outside the decimal-core-1 limits (RFC 0135)
   is `NUM-03` and is not then judged for sign.
5. **A landlord-to-tenant payment is not rent.** It is a signed concession or
   credit, which RFC 0100 D6 keeps outside the table.
6. **The roll says whether its rents are before or after free rent.**
   `rent_roll.rent_basis` is `"before_free_rent"` (the rent the lease sets
   for the period, with any abatement stated as a concession) or
   `"after_free_rent"` (the rent payable in the period, zero during a free
   period). It is required as soon as the roll states an average rent per
   area or a rent-weighted lease term, and it is never inferred from a zero.
7. **Average in-place rent per area is over all occupied area.**
   `rent_roll.in_place_rent_per_sqft` = Σ stated base rent ÷ Σ area of the
   suites that are not vacant, zero-rent suites included. The quotient over
   rent-paying area only is a different figure and is shown only under the
   words "per rent-paying area"; no field of this draft carries it.
8. **A weighted lease term states its weight.**
   `rent_roll.weighted_lease_term` is `{ "years", "weight" }` with `weight`
   `"rent"` or `"area"`. It reads each non-vacant tenant that states
   `remaining_term_years`; a suite with no lease has no term and is in
   neither. Weighted by rent, a zero-rent tenant has zero weight by
   arithmetic and the measure also needs `rent_basis`. When every weight is
   zero the term is undefined: it is stated `null`, and a stated number,
   zero included, is a failed claim (the rule of the Receipt specification
   for a weighted average whose weights sum to zero).
9. **A subsidised unit states the full contract rent.**
   `units[].monthly_rent` is the whole rent the owner is owed, and the part
   paid by the subsidy is split out in `units[].subsidy_monthly`, a
   nonnegative amount not above the rent. The tenant-paid part is the
   difference and is not stated as the rent.
10. **An owner-occupied suite states what its lease says.** Without a lease
    the base rent is a stated zero. With a lease it is the lease rent, and
    the tenant carries `related_party: true`. A market rent for the suite
    goes in a market-rent field (`tenants[].market_rent_annual`) and never
    in `base_rent_annual`.

Rules 6–10 add members and need one structural code, written `RENT-01`
below. **[M]**

### Worked documents

Figures by hand. Building of 20,000 sq ft.

**R1 — ordinary.** `rent_basis: "after_free_rent"`. Suite 100: occupied,
10,000 sq ft, rent 240,000 (24.00 per sq ft), 4 years remaining. Suite 200:
occupied, 5,000 sq ft, rent 0 during a free year, with one step to 110,000
on 2028-01-01, 6 years remaining. Suite 300: vacant, rent `null`.
`in_place_rent_annual` 240,000 + 0 = 240,000. Two tenants have a stated
rent; one of them is a zero-rent occupied tenant; occupied area 10,000 +
5,000 = 15,000 sq ft, 75% of the building.

- `in_place_rent_per_sqft`: 240,000 ÷ 15,000 = 16.00, after free rent.
  Per rent-paying area the same rent is 240,000 ÷ 10,000 = 24.00, which is
  not the in-place average.
- Lease term weighted by rent: (240,000 × 4 + 0 × 6) ÷ 240,000 = 4.00.
  Weighted by area: (10,000 × 4 + 5,000 × 6) ÷ 15,000 = 70,000 ÷ 15,000 =
  4.67. The document states `{ "years": 4.00, "weight": "rent" }`.

Expected: no finding; both stated measures verified.

**R2 — edge: zero in every spelling.** Four occupied or holdover suites of
5,000 sq ft with rents `-0`, `0.00`, `0e5`, `0`; per-area rents `-0.0`,
`0e0`, `-0e-2`; one zero step followed by a 120,000 step; 2, 3, 4 and 5
years remaining. In-place rent 0; four stated rents, four zero-rent occupied
tenants, occupied area 20,000; `in_place_rent_per_sqft` 0 ÷ 20,000 = 0.00.
The rent-weighted term is undefined (weights sum to 0) and is stated `null`;
the area-weighted term is (2 + 3 + 4 + 5) × 5,000 ÷ 20,000 = 3.50. Expected:
no finding.

**R3 — must be refused: negative rent.** Suite 200 states
`base_rent_annual: -60000` and `base_rent_per_sqft: -12.00` to say the
landlord pays the tenant 60,000 a year, with `in_place_rent_annual: 180000`
(240,000 − 60,000). Expected: `SIZE-01` at both fields. The admissible
statement is rent 0 and a separate signed payment of −60,000.

**R4 — must be refused: tokens.** `base_rent_annual: -1e-400` is `NUM-03`
(exponent beyond 128); `base_rent_per_sqft: -1e-18` is `SIZE-01`; a step of
`-1` is `LSE-01`.

**R5 — must fail: the rent-paying average stated as the in-place average.**
R1's roll stating `in_place_rent_per_sqft: 24.00` and an area-weighted term
of 4.67. Expected: the average fails (16.00 computed); the term verifies.

**R6 — must fail: an undefined term stated as zero.** Two occupied suites of
5,000 sq ft, both at rent 0, 2 and 4 years remaining, stating
`{ "years": 0, "weight": "rent" }`. The weights sum to 0, so no term exists.
Expected: failed. Weighted by area the term would be (2 + 4) × 5,000 ÷
10,000 = 3.00.

**R7 — must be refused: a measure without its basis.** R1's two occupied
suites stating `in_place_rent_per_sqft` with no `rent_basis`; a weighted
term with `weight: "income"`; a subsidised unit stating `monthly_rent: 400`
(the tenant-paid part) beside `subsidy_monthly: 1100`; a unit stating
`subsidy_monthly: -1100`. Expected: `RENT-01` at `rent_basis`, at `weight`
and at the first subsidy, `SIZE-01` at the second.

**R8 — ordinary: subsidy and owner occupation.** A subsidised unit:
contract rent 1,500 a month, of which the subsidy pays 1,100 and the tenant
1,500 − 1,100 = 400; stated `monthly_rent: 1500`, `subsidy_monthly: 1100`.
Suite 100, 5,000 sq ft, occupied by the owner with no lease:
`base_rent_annual: 0`, `related_party: true`, `market_rent_annual: 120000`.
Suite 200, 4,000 sq ft, let to an affiliate under a lease at 96,000 with 5
years remaining: `base_rent_annual: 96000`, `related_party: true`,
`market_rent_annual: 100000`. In-place rent 96,000; occupied area 9,000;
`in_place_rent_per_sqft` 96,000 ÷ 9,000 = 10.67 (10.666…); both weighted
terms 5.00, because only suite 200 has a term. Expected: no finding.

### Rationale from the worked documents

A native sign test can read the negative token `-1e-400` as zero; rule 4
therefore proposes judging the token under the numeric limits first. R8
separates the area used for in-place average rent from the leased area used
for a weighted lease term. A suite with no lease states no term. These are
proposed rules, not evidence of accepted behavior.

## Scope of the proposal

Prelaunch 4.x; no compatibility layer. Reader and Verifier tiers both apply
`SIZE-01`; no profile changes. Format § 5.5 and § 4.3, the rent-roll
schemas, the size-contract tables in both hosts and the lease prose change
together. A record with a negative tenant rent, valid today, becomes
invalid, and a roll that states `in_place_rent_per_sqft` now needs
`rent_basis`.

## Conformance impact

No existing case changes; `conformance/lease/` has no zero or negative base
rent case. Add `conformance/documents/malformed/` cases for R3 and R4 beside
`54-size-negative-rent`, and `conformance/lease/valid-zero-base-rent` and
`valid-zero-rent-spellings` for R1 and R2; one case each for R5–R8. Any
existing record that states `in_place_rent_per_sqft` gains `rent_basis` with
the implementation.

## Reference implementation

Follow-up. **Files affected:** `packages/uwmd-verify/src/size-contract.ts`,
`implementations/python/uwmd_size_contract.py`, and the starter rent-roll
derivations that test `rent > 0`. **API surface:** none. **Test plan:** the
cases above in both hosts; a starter test that a zero-rent occupied tenant
stays in tenant count, occupied area and expiry schedule.

## Alternatives considered

Choices B and C are in the table. A fourth, a required reason on every zero
(`free_rent | percentage_only | owner_occupied | other`), was left out: it
adds a vocabulary to settle before the sign rule can ship. **[M]**

## Unresolved questions

- **[M]** Whether the in-place totals join the table with the two tenant
  fields, or only the tenant fields.
- **[M]** Where a commercial landlord-to-tenant payment is stated. The
  multifamily roll has `concession`; a commercial tenant has no typed home.
- **[M]** Whether the two table names with no template field
  (`tenants[].rent_psf`, `tenants[].leased_sf`) are corrected here.
- **[M]** The names and homes of the members rules 6–10 add
  (`rent_basis`, `weighted_lease_term`, `subsidy_monthly`, `related_party`,
  `market_rent_annual`), the code `RENT-01`, and whether a field for the
  "per rent-paying area" figure is wanted.
- **[M]** Whether the multifamily roll, whose unit rents are monthly, takes
  the same `rent_basis`.

## Proposed practice choices

Proposed choices and their rationale follow. None is an accepted ruling.

| Question | Proposed choice | Reason | Source |
|---|---|---|---|
| Average in-place rent per area | Over all occupied area (R1: 16.00). The 24.00 is shown only as "per rent-paying area" (rule 7) | A zero-rent suite is occupied area that earns nothing; leaving it out overstates what the building earns per occupied foot | [8] |
| Before or after free rent | The roll must say which (rule 6) | The same lease gives two rents during an abatement, and an average is meaningless without knowing which was read | judgment |
| Zero rent in a rent-weighted term | Zero weight; the term states its weight and the rent basis. When all rents are zero the term is undefined, not zero (rule 8, R6) | The weight is the rent, and a division by a zero weight has no result | [8] for the weighting; the undefined case is judgment |
| Subsidised unit | The full contract rent, with the subsidy split out (rule 9, R8) | Contract rent is the whole rent payable to the owner, whoever pays each part | [9] |
| Owner-occupied suite | No lease: zero. A lease: the lease rent, with the related party flagged. Market rent in its own field (rule 10, R8) | The roll states contracts; a market estimate is not a contract, and a related-party rent is not an arm's-length one | judgment |

## Sources

- [8] INREV, *Definitions*, <https://www.inrev.org/definitions/EN/>
- [9] 24 CFR 880.201, definition of contract rent.

## Prior art

RFC 0100 (closed nonnegative table and its extension route), RFC 0055
(`LSE-01`), RFC 0132 (zero collected rent stays zero).
