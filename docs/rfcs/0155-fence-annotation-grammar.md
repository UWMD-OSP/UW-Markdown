---
rfc: 0155
title: Give the fence annotation a grammar every reader applies
status: draft
author: UWMD maintainers
created: 2026-12-29
affects:
  - format-spec
  - protocol-spec
  - core-library
  - conformance-corpus
depends_on:
  - 0102
---

# RFC 0155: Give the fence annotation a grammar every reader applies

**Draft.** Design proposal. No normative text, schema or implementation
changes with this document. **[M]** marks a maintainer decision. No financial
rule is involved.

## Summary

The opening line of a block carries `[key=value ...]`. The Format shows the
form and lists the keys, but does not say what a reader does with a word that is
not `key=value`, a key stated twice, or an empty or quoted value. One host reads
such a block; the other refuses the document.

## The text today

- Format §2.4: `json uw:section=<section_id> [key=value ...]`, a table of
  optional keys, and no rule for anything else.
- Protocol §V.13.2: "conflicting/repeated fence attribute keys MUST refuse",
  for a signer or signature verifier only.

## What each host does

| Rest of the opening line | Reference | Python |
|---|---|---|
| `variant=a variant=b` | accepted; the last one wins | refused without a code |
| `variant=a draft` | accepted; the word is ignored | refused without a code |
| `variant=` | accepted | refused without a code |
| `variant="a b"` | accepted; the quotes are not read | refused without a code |
| `team=blue` (unknown key) | accepted | accepted |
| Keys separated by a tab | accepted | accepted |

### Example document

A record with one `noi_model` block opened as
`json uw:section=noi_model variant=base variant=downside`. The reference reads
the downside case, silently; the Python host reads nothing.

## Options

| | A — refuse with a code (recommended) | B — ignore what is not `key=value`, refuse a repeated key | C — ignore all |
|---|---|---|---|
| Rule | After the section, only `key=value` words separated by spaces or tabs; key and value nonempty, without quotes or spaces; no key twice. Anything else is refused. | As A for a repeated key only | Last value wins, other words are ignored |
| Gain | One reading; the same rule before and after signing | Tolerates notes on the fence line | No document is refused |
| Cost | A stray word stops the document | A quoted value is half read | Two variants can be confused without a message |

Unknown keys stay accepted under every option.

## Recommendation

Option A, with the registered code `SOURCE_BLOCK_MALFORMED` and the line number.

## Conformance impact

One case for each row of the table. No tracked example uses a refused form.

## Unresolved questions

- **[M]** Option A, B or C.
- **[M]** Whether a repeated key with the same value twice is also refused.
  Recommended: yes, as §V.13.2 has it.
