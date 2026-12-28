---
rfc: 0143
title: State the LTV basis of a leasehold loan after a fee sale
status: draft
author: UWMD maintainers
created: 2026-12-26
affects:
  - format-spec
  - protocol-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0067
  - 0092
  - 0138
---

# RFC 0143: State the LTV basis of a leasehold loan after a fee sale

**Draft.** Design proposal for issue #657. No normative text, schema or
implementation changes with this document. It builds on RFC 0067, itself a
draft, which defers "Fee-sale / closing bifurcation" and the "Financing
treatment of leasehold mortgages". **[M]** marks a maintainer decision. Underwriting practice choices remain proposals; their rationale and public
sources appear under "Proposed practice choices".

## Open before acceptance

- Resolve the dependency on draft RFC 0067 and construction, bridge and supplemental-loan treatment.
- Approve the two cost denominators and the newly operative loan purpose explicitly.

## Summary

When a buyer sells the land to a ground lessor at closing and finances the
remaining leasehold, the loan's collateral is the leasehold, not the property
that was bought. Add leasehold values to the closed `ltv_basis` vocabulary:
for a purchase, the lower of the net leasehold price and the appraised
leasehold value; for a refinance, the leasehold value. Refuse every
whole-property basis on a record that states a fee sale or a leasehold
interest, take the fee sale out of the loan-to-cost denominator, and give the
measure that adds the ground lessor's payment to the loan its own name.

## Motivation

The `ltv` card divides `debt_structure.loan_amount` by the denominator that
`debt_structure.ltv_basis` selects: `purchase-price`, `underwritten-value` or
`total-project-cost` (`spec/metrics/builtin.json`; Protocol § VIII.5.1, "no
fallback is permitted"). None says which estate was valued. The `ltc` card
divides the loan by `sources_uses.uses.total`.

Take a 50,000,000 purchase, a simultaneous 15,000,000 sale of the fee, and a
21,000,000 leasehold loan. On `purchase-price` the record states and verifies
21,000,000 ÷ 50,000,000 = 42%, against collateral that cost 35,000,000. The
`ltc` card gives the same 42% on total uses of 50,000,000, and
`total-project-cost` gives about 41% on a cost of 51,000,000. Each document
is internally consistent and overstates the collateral by the fee. Nothing
today can detect it: there is no fee-sale source line (Format § 4.8) and no
interest type (`docs/KNOWN-LIMITS.md`, "Do not infer a legal interest").

## Proposed change

| | Choice A — named leasehold bases (recommended) | Choice B — one free "stated collateral value" basis | Choice C — no new basis |
|---|---|---|---|
| Shape | `ltv_basis: leasehold-lower-of \| leasehold-value \| leasehold-net-cost` | `ltv_basis: stated-collateral-value` with `ltv_denominator: {value, interest, source}` | author types the leasehold value into `underwritten_value` |
| Makes impossible | a further denominator without another vocabulary change; a whole-property LTV or loan to cost on a leasehold record; a purchase measured on value alone | checking the denominator against anything: any figure is admissible | telling which interest was valued; refusing the 42% above |

### Choice A in full

**Fields.**

| Field | Type and rule |
|---|---|
| `ownership.interest_type` | As RFC 0067: `"fee_simple" \| "leasehold"`; absent means unstated, never fee simple. |
| `sources_uses.sources.fee_sale_proceeds` | New. Number ≥ 0 or `null`: cash received at closing for the fee. Absent or `null` is unstated, never zero. |
| `valuation.leasehold_value` | New. Number > 0 or `null`: the appraised value of the leasehold interest, subject to the ground lease. |
| `valuation.leasehold_purchase_price` | New. Number > 0 or `null`: the price paid for a leasehold bought outright, with no fee sale at closing. |
| `debt_structure.ltv_basis` | Closed vocabulary gains `leasehold-lower-of`, `leasehold-value` and `leasehold-net-cost`. |
| `debt_structure.sizing_metrics.loan_plus_fee_sale_to_price` | New. Fraction: the combined measure below. It is not a loan to value. |

```json
{
  "ownership": { "interest_type": "leasehold" },
  "valuation": { "purchase_price": 50000000, "leasehold_value": 40000000 },
  "sources_uses": {
    "sources": { "fee_sale_proceeds": 15000000 },
    "uses": { "total": 50000000 }
  },
  "debt_structure": {
    "loan_amount": 21000000, "loan_purpose": "acquisition",
    "ltv_basis": "leasehold-lower-of",
    "sizing_metrics": { "ltv": 0.60, "ltc": 0.60, "loan_plus_fee_sale_to_price": 0.72 }
  }
}
```

**Net leasehold price.** One of two statements, never both:

- after a fee sale: `valuation.purchase_price − sources_uses.sources.fee_sale_proceeds`;
- bought outright: `valuation.leasehold_purchase_price`.

**Cards.** Unit, `round_to` 6 and minimum 2 stated decimals are unchanged.

- `ltv`, `leasehold-lower-of`: `loan_amount / min(net leasehold price, valuation.leasehold_value)`
- `ltv`, `leasehold-value`: `loan_amount / valuation.leasehold_value`
- `ltv`, `leasehold-net-cost`: `loan_amount / (sources_uses.total_project_cost − fee_sale_proceeds)`;
  nothing is subtracted for a leasehold bought outright
- `ltc`: `loan_amount / (sources_uses.uses.total − fee_sale_proceeds)` when a
  fee sale is stated. Uses stay stated gross, with the proceeds as a source;
  only the denominator is net.
- `loan_plus_fee_sale_to_price` (new card):
  `(loan_amount + fee_sale_proceeds) / valuation.purchase_price`. The ground
  lessor's part is the price it paid for the fee, never a capitalised ground
  rent. Its label and every rendering say "loan plus fee-sale proceeds to
  price"; it is never labelled, stated or rendered as loan to value or LTV.

**Rules.**

1. A leasehold basis requires `interest_type: "leasehold"` and a stated
   `loan_purpose`.
2. `purchase-price`, `underwritten-value` and `total-project-cost` are
   refused for a loan on a record that states `interest_type: "leasehold"`
   or a positive `fee_sale_proceeds`.
3. **A purchase is measured on the lower of price and value.** With
   `loan_purpose: "acquisition"`, `leasehold-value` is refused; the value
   basis is `leasehold-lower-of`. `leasehold-net-cost` stays admissible as
   the cost basis.
4. **A refinance is measured on value only.** With `loan_purpose`
   `"refinance"` or `"cash_out_refi"`, the only admissible basis is
   `leasehold-value`.
5. A missing or `null` operand makes the statement unverifiable (`REQ-02`);
   an absent fee sale is not a zero. `leasehold-lower-of` needs both the net
   price and the value. A zero denominator is `NUM-01`, a negative one
   `NUM-02`.
6. Stating both `leasehold_purchase_price` and a positive
   `fee_sale_proceeds` is refused: the net price would have two statements.
7. `conventions.ltv_basis`, when supplied, must still equal the loan's own
   basis (Format § 2.2); its vocabulary gains the same values.
8. Nothing is derived: the leasehold value is stated, never capitalised from
   income, and ground rent is not treated as debt.

Rules 1–4 and 6 need one new structural code, written `LTV-01` below.
**[M]**

### Worked documents

Figures by hand. Purchase 50,000,000; fee sold for 15,000,000; net leasehold
price 50,000,000 − 15,000,000 = 35,000,000; appraised leasehold value
40,000,000; loan 21,000,000; total uses 50,000,000; total project cost
51,000,000. "Purchase" is `loan_purpose: "acquisition"`.

| Doc | Basis and inputs | Arithmetic | Expected |
|---|---|---|---|
| L1 ordinary | purchase, `leasehold-lower-of`, stated LTV 0.60, LTC 0.60, combined 0.72 | min(35,000,000; 40,000,000) = 35,000,000; 21,000,000 ÷ 35,000,000 = 0.600000. LTC 21,000,000 ÷ (50,000,000 − 15,000,000) = 0.600000. Combined (21,000,000 + 15,000,000) ÷ 50,000,000 = 0.720000 | all three verified |
| L2 ordinary | purchase, `leasehold-lower-of`, value 30,000,000, stated 0.70 | min(35,000,000; 30,000,000) = 30,000,000; 21,000,000 ÷ 30,000,000 = 0.700000 | verified |
| L3 edge | leasehold bought outright: `leasehold_purchase_price` 35,000,000, value 36,000,000, loan 20,000,000, stated 0.5714 | 20,000,000 ÷ 35,000,000 = 0.571428… → 0.571429; 0.5714 at 4 decimals | verified |
| L4 edge | L1 with no `leasehold_value` | lower-of lacks an operand | unverifiable, `REQ-02` |
| L5 edge | fee sold for the whole 50,000,000 | min(0; 40,000,000) = 0 | unverifiable, `NUM-01` |
| L6 refused | `purchase-price`, stated 0.42 | 21,000,000 ÷ 50,000,000 = 0.42 would verify | refused, `LTV-01` |
| L7 refused | `total-project-cost`, stated 0.4118 | 21,000,000 ÷ 51,000,000 = 0.4118 would verify | refused, `LTV-01` |
| L8 failed | purchase, `leasehold-lower-of`, stated 0.525 (the value figure) | computed 0.600000 | failed |
| L9 refused | a leasehold basis with no `interest_type` | — | refused, `LTV-01` |
| L10 refused | purchase with `leasehold-value`, stated 0.525 | 21,000,000 ÷ 40,000,000 = 0.525 would verify | refused, `LTV-01` |
| L11 ordinary | refinance, no purchase stated, `leasehold-value`, stated 0.525 | 21,000,000 ÷ 40,000,000 = 0.525000 | verified |
| L12 refused | refinance with `leasehold-lower-of` | — | refused, `LTV-01` |
| L13 ordinary | purchase, `leasehold-net-cost`, stated 0.5833 | 21,000,000 ÷ (51,000,000 − 15,000,000) = 0.583333… | verified |
| L14 failed | LTC stated 0.42 on gross uses | computed 21,000,000 ÷ 35,000,000 = 0.600000 | failed |
| L15 refused | `leasehold_purchase_price` beside a 15,000,000 fee sale | — | refused, `LTV-01` |
| L16 refused | a leasehold basis with no `loan_purpose` | — | refused, `LTV-01` |

The first draft's ordinary case on `leasehold-value` for this purchase
(52.5%) is L10 and is now refused: on a purchase the measure is 60%.

### Rationale from the worked documents

L7 and L14 expose both the `total-project-cost` and `ltc` paths. L1 uses two
different stated cost homes; subtracting the same fee sale does not make
those denominators equal. L3 separates an outright leasehold purchase from
a fee-sale transaction. The proposal must decide loan-purpose scope rather
than treating construction financing as a purchase by implication.

## Scope of the proposal

Prelaunch 4.x; no compatibility layer. Depends on RFC 0067's
`interest_type`; if that RFC changes the name or home, this one follows.
Reader tier admits the fields; Verifier tier applies the branches and the
refusals. `debt-structure-ltv.schema.json`, the conventions registry, the
twelve class `ltv` cards, every `ltc` card, the new card, Format §§ 4.6–4.8
and both hosts change together. `loan_purpose`, descriptive until now, gains
its first rule. No existing record states any new field, so no existing
fixture moves.

## Conformance impact

New `conformance/vectors/coverage/` or metric statement-home cases for
L1–L16 and the probes. No existing case changes.

## Reference implementation

Follow-up, after RFC 0067. **Files affected:** `spec/metrics/builtin.json`
and the generated dictionary, the twelve builtin packs, the LTV schema, the
pro-forma convention registry, `validator.ts`, Python mirrors, the starter
Excel layout for the LTV and LTC rows. **API surface:** none beyond the
vocabulary and the new card. **Test plan:** the table above in both hosts;
pack and Excel parity for every branch.

## Alternatives considered

Choices B and C are in the table. A separate card (`ltv_leasehold`) instead
of new basis values was also weighed: it would leave the generic `ltv` free
to state 42% on the same record. Keeping `total-project-cost` and making its
denominator net on a leasehold record was weighed against the named
`leasehold-net-cost`: one name would then mean two denominators.

## Unresolved questions

- **[M]** Order of work with RFC 0067, and the code for rules 1–4 and 6.
- **[M]** Whether `fee_sale_proceeds` belongs in `sources` or in the RFC 0067
  ground-lease section.
- **[M]** The names `leasehold-lower-of`, `leasehold-net-cost`,
  `leasehold_purchase_price` and `loan_plus_fee_sale_to_price`.
- **[M]** Whether `leasehold-net-cost` is wanted beside the net `ltc`, given
  the two cost figures above.
- **[M]** That `loan_purpose` now selects the admissible basis.
- **Open, practice.** The basis for `construction`, `bridge` and
  `supplement` loans on a leasehold. The proposal covers purchases and
  refinances only. This draft adds no rule for the other purposes and does
  not pick one.

## Proposed practice choices

Proposed choices and their rationale follow. None is an accepted ruling.

| Question | Proposed choice | Reason | Source |
|---|---|---|---|
| Basis on a purchase | The lower of the net leasehold price and the appraised leasehold value (L1: 60%, not 52.5%) (rule 3) | Supervisory loan-to-value on a purchase is measured on the lesser of cost and value | [11], [12] |
| A leasehold bought outright | Its own price field (L3) | A price that was paid is a fact; a zero fee sale that never happened is not | judgment |
| The combined 72% | A separate named measure on the price paid for the fee; never called loan to value | It adds a second capital provider's payment to the loan, so it measures leverage on the whole property, not this lender's cover | [13] |
| Loan to cost after a fee sale | Uses are stated gross; the denominator is net of the fee sale (L1: 21 ÷ 35 = 60%). `total-project-cost` is refused unless net of the fee sale | The cost of the collateral is what remained after the fee was sold | judgment |
| Basis on a refinance | The leasehold value only (rule 4, L11) | No price was paid at a refinance | [12] |

## Sources

- [11] 12 CFR Part 34, Subpart D, Appendix A, Interagency Guidelines for
  Real Estate Lending Policies (value as the lesser of cost and appraised
  value for a purchase).
- [12] Office of the Comptroller of the Currency, Comptroller's Handbook,
  *Commercial Real Estate Lending*, version 2.0.
- [13] Annual report of a ground lessor for 2025,
  <https://www.sec.gov/Archives/edgar/data/1095651/000109565126000010/safe-20251231x10k.htm>

## Prior art

RFC 0060 (a ground lease is tenure, not a tranche), RFC 0067 (tenure and the
ground-lease contract), RFC 0092 and RFC 0138 (explicit `ltv_basis`, no
fallback), the existing `value_used_for_ltv_basis: lesser_of` for fee loans.
