# @uwmd/batch

Collection CSV serializes projected metric objects as JSON inside the CSV
cell. The summary selects finite numeric quick metrics and declared coverage
selector strings, excluding `dscr`, `debt_yield`, `dscr_underwritten`,
`dscr_inplace` and `debt_yield_inplace`. Fields
outside this documented summary selection do not produce omission warnings;
the complete fact table retains the source fields.

A local, deterministic collection indexer for `.uwx.md` records. It validates every deal, records a semantic digest, and emits `uwmd-collection.json` plus a spreadsheet-safe CSV index.

```bash
npx @uwmd/batch deals --out batch-output
```

The index is a projection over canonical deal files, not a storage protocol. A host may import it into any database without changing `.uwx.md` semantics.

Location fields may be empty strings, as in a newly initialized record. Batch
keeps the record's identity and facts without filling in an address. Missing or
non-string location fields still produce a `MISSING_UW_ENVELOPE` error.

## Read-only workflow projections

`filterUWMDCollection(index, filters)` narrows an existing index by asset class,
deal stage, flag, or a named quick-metric comparison. `summarizeUWMDCollection(index)`
returns deterministic asset-class, stage, and flag summaries. `projectUnderwritingQueue(index)`
returns every matching candidate ordered by `blocking_flags`, then error count,
warning count, and path. Invalid candidates stay visible in the index, summary,
and unfiltered queue; none of these helpers changes a deal file.

## Corpus fact table (`--facts`)

```bash
npx @uwmd/batch deals --out batch-output --facts
```

Adds `uwmd-facts.jsonl` — one JSON object per line, one line per JSON fact in
every parseable deal — plus `uwmd-facts-manifest.json` with the counts and the
skip list. Each row is a normative `block_values` row (UW CSV Bundle spec §3,
produced by `@uwmd/verify`'s `flattenEnvelopeBlockValues`, never re-implemented
here) prefixed with the deal's identity: `path`, `deal_id`, `asset_class`,
`semantic_digest`, and `valid`. Deals that parse but fail validation are
included with `valid: false`; files that cannot produce an envelope are listed
in the manifest's `deals_skipped` — the fact table never silently drops a deal.

Asset-class filters and `by_asset_class` summaries key on each record's stated
`asset_class`. The twelve official classes have one spelling each (RFC 0080),
so there is nothing to fold together.

The JSONL loads directly into DuckDB (`read_json('batch-output/uwmd-facts.jsonl')`),
Snowflake, ClickHouse, or Pandas. The durable key for a fact is
`(semantic_digest, block_ref, scope, pointer)`. See the
[data-lake guide](../../docs/DATA_LAKE.md) for the full pipeline.
