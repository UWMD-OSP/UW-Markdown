---
rfc: 0145
title: State where round_to applies in a stochastic summary, and the sampler in full
status: draft
author: UWMD maintainers
created: 2026-12-26
affects:
  - protocol-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0005
  - 0023
  - 0088
---

# RFC 0145: State where round_to applies in a stochastic summary, and the sampler in full

**Draft.** No normative text, schema or implementation changes with this
document. The worked declarations below distinguish readings of Protocol
§ VIII.8; this draft proposes explicit procedure text. **[M]** marks a
maintainer decision. D1 is a numerical rule: it is
laid out with every choice and not settled here.

## Open before acceptance

- Vote on the rounding alternatives and explicitly decide nonfinite sampled-input handling.
- Retain and decide the disclosed change to nonboolean return_samples.

## Summary

Write down, in § VIII.8, what the published reference and the frozen corpus
already do: each draw's formula value is quantized once at `round_to`; every
statistic is computed from the quantized draws; `mean` and `stddev` are
reported unrounded. Add the generator constants, the three inverse-CDF
formulas with their operation order, the strict parameter limits, the meaning
of `median`, of `return_samples` and of a seed above 2⁵³. No frozen
expectation moves and no declaration the reference accepts is refused.

## Motivation

The smallest declarations that separate two readings of the text. All use
one input `x.v`, formula `x.v`, seed 42 unless stated. The columns show
competing readings, not evidence of a completed comparison run. Current
behavior can be reproduced with the stochastic tests in both hosts.

| # | Declaration | Reading A | Reading B |
|---|---|---|---|
| G1 | `uniform(0,1)`, `samples: 3`, `round_to: 0`, mean, stddev, min | mean 0.6666666666666666, stddev 0.5773502691896258, min 0 | mean 1, stddev 0, min 0 |
| G2 | `uniform` with `min: 5, max: 5` | `CALC-STOCH-003` | accepted, mean 5 |
| G3 | `normal` with `stddev: 0` | `CALC-STOCH-003` | accepted, mean 5 |
| G4 | `return_samples: 1`, `samples: 2`, `round_to: 6` | samples `[0.158027, 0.733666]` | no samples |
| G5 | `return_samples: true`, same | `[0.158027, 0.733666]` | `[0.15802686859384152, 0.7336664610327854]` |
| G6 | `seed: 9007199254740993`, `samples: 2`, `round_to: 6`, mean | 0.225161 (the stream of seed 9007199254740992) | 0.388659 |
| G7 | `normal` drawn at a uniform of exactly 0 | clamps to the smallest positive double | counts a failed draw |

G1 is § VIII.8.4 against § VIII.5: "quantized once" does not say whether the
draw or the statistic is the result. G2 and G3 are the undefined word
"malformed" in § VIII.8.5. G6 is new: a JSON integer above 2⁵³ is one number
to a host that reads integers exactly and another to a host that reads
binary64. G7 names a generator boundary and two different proposed rules.

The text also leaves out the generator's multiplier and increment
(§ VIII.8.2), every sampling formula (§ VIII.8.3), the list of statistics
(only RFC 0005 has it) and what `median` means for an even count.

## Proposed change

### D1. Where `round_to` applies **[M]**

| | Choice A — as published (recommended) | Choice B | Choice C |
|---|---|---|---|
| Draws | quantized once | quantized once | not quantized |
| `min`, `max`, `median`, percentiles | a quantized draw | a quantized draw | quantized once |
| `mean`, `stddev` | unrounded binary64 of the quantized draws | then quantized once | of raw draws, quantized once |
| G1 result | 0.6666666666666666, 0.5773502691896258 | 1, 1 | 1, 0 |
| Frozen corpus | unchanged | every `mean` and `stddev` moves | every `mean` and `stddev` moves |

Quantization is monotone, so the order statistics are the same number under
all three choices. The decision is only about `mean` and `stddev`.

**Does A contradict another rule?** Not in the letter. § VIII.5 quantizes
"the `value` a host reports for a calculation"; a summary is not a
`CalcResult.value` (§ VIII.7.3 keeps structured results out of it) and no
receipt digests a summary. Two sentences of § VIII.5 do sit against it, so
both readings are shown:

- "There is deliberately no unspecified precision mode." Under A a result
  echoes `round_to: 0` beside a mean printed to sixteen digits.
- "Any digest taken over calc outputs MUST be taken over quantized values."
  Harmless today; it would bind the day a summary enters a receipt.

A stays reproducible because the summation order is stated below and uses
only `+ − × ÷` and `sqrt`. B is the reading that removes both tensions; it
changes every published mean and standard deviation (case 01: mean
10050735.275310002 → 10050735.28, stddev 1169107.5606607473 → 1169107.56).
C summarizes raw draws before quantization. The recommendation is A with
one sentence added to § VIII.5 that names the exception.

### D2 to D6

| | Recommended (the reference today, except D3) | Alternative | Alternative |
|---|---|---|---|
| D2 limits | `uniform`: `min < max`. `normal`: `stddev > 0`. `triangular`: `min ≤ mode ≤ max` and `min < max`. All parameters finite numbers. | allow the degenerate point (`min = max`, `stddev = 0`): accepts what the reference refuses | — |
| D3 `return_samples` | set only by JSON `true`; any other value is "not set", never a refusal. Samples are the quantized draws, draw order, failed draws left out; `[]` when all fail. | host truthiness (reference today): `"false"` and `[]` are true in one host and false in another | refuse a non-boolean: needs a new code and refuses accepted declarations |
| D4 `median` | nearest rank at 50: `sorted[ceil(n/2) − 1]`, the lower middle value for an even count | mean of the two middle values: an arithmetic step, and `median` stops being an observed draw | — |
| D5 seed and samples | the binary64 value of the JSON number, which must be integral; the seed is added modulo 2¹²⁸, so a negative seed is admitted | refuse a seed outside ±(2⁵³ − 1): refuses accepted declarations | exact integer: the reference moves and every binary64 JSON reader needs a second parser |
| D6 normal at `u = 0` | replace `u` by 2⁻¹⁰⁷⁴ | count a failed draw | — |

### Exact wording

**§ VIII.5, after "Digests".** "A stochastic summary (§ VIII.8.4) is the one
reported calc output with members that are not quantized: `mean` and
`stddev`. They are reproducible because § VIII.8.4 fixes their operation
order. A digest that ever covers a summary MUST state how it treats them."

**§ VIII.8.1, after the example.** "`seed` and `samples` are read as the
binary64 value of their JSON number, which MUST be an integer. A seed whose
magnitude exceeds 2⁵³ − 1 is therefore the seed of its nearest double.
`return_samples` is set only by the JSON value `true`; any other value is
the same as its absence."

**§ VIII.8.2, replacing the first paragraph.** "State is 128 bits; all
arithmetic is modulo 2¹²⁸. Multiplier `0x2360ED051FC65DA44385DF649FCCF645`,
increment `0x5851F42D4C957F2D14057B7EF767814F`. *Step*: state ← state ×
multiplier + increment. *Seed*: state ← 0; step; state ← state + seed
(a negative seed is added as its residue); step. *Output*: step; x ← the
high 64 bits XOR the low 64 bits; r ← the top 6 bits of the state; return x
rotated right by r. Each input of each draw consumes exactly one output,
in declared order, whether or not the draw later fails."

**§ VIII.8.3, replacing the exactness table and the three paragraphs after
it.** "With `u` the uniform double of § VIII.8.2, in binary64, evaluated in
the order written:

- `uniform`: `min + u × (max − min)`.
- `triangular`: `span = max − min`; `split = (mode − min) / span`. If
  `u < split`: `min + sqrt(u × span × (mode − min))`. Otherwise
  `max − sqrt((1 − u) × span × (max − mode))`.
- `normal`: `mean + stddev × z(u)`; if `u` is 0 use 2⁻¹⁰⁷⁴. With
  `tail(q) = (((((c1·q + c2)·q + c3)·q + c4)·q + c5)·q + c6) / ((((d1·q + d2)·q + d3)·q + d4)·q + 1)`:
  for `u < 0.02425`, `z = tail(sqrt(−2 × log(u)))`; for `u > 1 − 0.02425`,
  `z = −tail(sqrt(−2 × log(1 − u)))`; otherwise `q = u − 0.5`, `r = q × q`,
  `z = ((((((a1·r + a2)·r + a3)·r + a4)·r + a5)·r + a6) × q) / (((((b1·r + b2)·r + b3)·r + b4)·r + b5)·r + 1)`.
  `log` is the pinned logarithm of § VIII.5.2.

| | 1 | 2 | 3 | 4 | 5 | 6 |
|---|---|---|---|---|---|---|
| a | −3.969683028665376e1 | 2.209460984245205e2 | −2.759285104469687e2 | 1.38357751867269e2 | −3.066479806614716e1 | 2.506628277459239 |
| b | −5.447609879822406e1 | 1.615858368580409e2 | −1.556989798598866e2 | 6.680131188771972e1 | −1.328068155288572e1 | |
| c | −7.784894002430293e-3 | −3.223964580411365e-1 | −2.400758277161838 | −2.549732539343734 | 4.374664141464968 | 2.938163982698783 |
| d | 7.784695709041462e-3 | 3.224671290700398e-1 | 2.445134137142996 | 3.754408661907416 | | |

A distribution is malformed (`CALC-STOCH-003`) when its `kind` is not one of
the three, a parameter is missing or not a finite number, `uniform` has
`min ≥ max`, `normal` has `stddev ≤ 0`, or `triangular` does not satisfy
`min ≤ mode ≤ max` with `min < max`."

**§ VIII.8.4, replacing the section.** "The statistics are `mean`, `median`,
`p10`, `p25`, `p75`, `p90`, `min`, `max` and `stddev`; any other name is
`CALC-STOCH-004`.

1. A draw whose formula value is a finite number is quantized once at the
   declaration's effective decimal places (§ VIII.5). Any other draw is
   counted in `failed_samples` and takes no further part.
2. Every statistic is computed from the `n` quantized draws.
3. `min`, `max` and the percentiles are quantized draws. With the draws
   sorted ascending, the `k`-th percentile is `sorted[ceil(k × n / 100) − 1]`
   (nearest rank, never interpolated). `median` is the 50th percentile: for
   an even `n`, the lower of the two middle draws.
4. `mean` is the draws added in draw order, left to right, divided by `n`.
   `stddev` is `sqrt(acc / (n − 1))`, where `acc` adds
   `(v − mean) × (v − mean)` in draw order; it is `null` when `n < 2`.
   Neither is quantized.
5. When `n` is 0 every requested statistic is present and `null`.
6. `samples`, present only when `return_samples` is set, are the quantized
   draws in draw order with failed draws left out; an empty array when
   `n` is 0."

## Worked documents

Uniform doubles of seed 42, from the stream: 0.15802686859384152,
0.7336664610327854, 0.7140943613027889. At `round_to: 0` they are 0, 1, 1.

| Doc | Arithmetic under Choice A | Expected |
|---|---|---|
| W1 = G1 | mean (0 + 1 + 1) ÷ 3; deviations −⅔, ⅓, ⅓; acc 4⁄9 + 1⁄9 + 1⁄9 = ⅔; sqrt(⅔ ÷ 2) = sqrt(⅓) | mean 0.6666666666666666, stddev 0.5773502691896258, min 0, median 1 |
| W2 | two draws at `round_to: 6`: 0.158027, 0.733666; mean (0.158027 + 0.733666) ÷ 2 | mean 0.44584650000000003, median 0.158027 |
| W3 | four draws, `uniform(0,100)`, seed 7, `round_to: 0`: 13, 88, 51, 96; sorted 13, 51, 88, 96; rank ceil(4 ÷ 2) = 2 | median 51, p25 13, p75 88 |
| W4 = G2, G3 | — | `CALC-STOCH-003` |
| W5 | `triangular` `min 1, mode 1, max 3` | accepted (`split` is 0) |
| W6 | `normal(1e308, 1.5e308)`, two draws: one overflows | `failed_samples: 1`, `stddev: null`, one sample |
| W7 | formula divides by zero on every draw | each statistic `null`, `samples: []` |
| W8 = G6 | seeds 9007199254740993 and 9007199254740992 | the same summary, 0.225161 |

## Rationale from the worked documents

The proposed exact percentile rank is `ceil(k × n / 100)`. W6 makes a single
surviving draw’s undefined sample standard deviation explicit. G6 separates
the binary64 seed carrier from exact-integer parsing. Reproduction must use
the pinned logarithm and the stated generator and quantizer, and must retain
the rounding alternatives until a decision is accepted.

## Scope of the proposal

Prelaunch 4.x; no compatibility layer. Under the recommendation no
declaration the published reference accepts is refused, and no frozen
expectation changes. One reported result changes shape: a declaration with a
non-boolean `return_samples` such as `1` no longer returns samples.
Alternatives that would refuse accepted declarations are marked in the D
table (D3 third column, D5 second column). Choice B or C of D1 would move
every published `mean` and `stddev`.

## Conformance impact

No existing case changes. New cases for W1 to W8 and G4, G5, each exact.
Whether case 04 keeps its tolerance is RFC 0149.

## Reference implementation

Follow-up. **Reference:** `return_samples` compared with `true`; comments
only otherwise. **Python:** quantize each draw, leave `mean` and `stddev`
unrounded, strict limits, quantized samples, the `u = 0` substitution, seed
through binary64. **Files:** `spec/UW_PROTOCOL.md` §§ VIII.5, VIII.8.1 to
VIII.8.4; `calc/stochastic.ts`; the Python stochastic module; the stochastic
corpus. **Test plan:** the worked documents in both hosts, bit-exact.

## Alternatives considered

In the tables. Interpolated percentiles were rejected by RFC 0005 and stay
rejected. A separate `summary_round_to` member was weighed for D1 and
dropped: it adds a knob where the question is which single rule applies.

## Unresolved questions

- **[M]** D1: A, B or C. A numerical rule; this draft recommends A and does
  not decide.
- **[M]** D5: whether an author should be warned when a seed is not exactly
  representable, without refusing it.
- **[M]** Whether a non-finite sampled input (W6) should fail the draw
  before the formula is evaluated. Both implementations fail it; the text
  says only "formula does not evaluate to a finite number".

## Prior art

RFC 0005 (stochastic calculations), RFC 0023 (the quantization boundary),
RFC 0088 (pinned logarithm). The generator is the published PCG
XSL-RR 128/64 with its default stream; the normal inverse is Acklam's
rational approximation.
