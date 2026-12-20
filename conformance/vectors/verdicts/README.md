# Record assessment vectors

`cases.json` follows the `uw-vector-1` operation schema in `schema.json`.
Read input and report paths from the repository root. Read the source as UTF-8,
preserving decimal spelling. A report fixture is a reviewed projection: compare
validity, selected readiness, aggregate arithmetic and all ordered diagnostic
tuples (report first, then each sorted check), including multiplicity, action,
params, period and pointer. `computed` is decimal text. `origins` is a count for
the sole profile target. `absent` and `summaries` are inventory assertions.
`received` exercises opaque diagnostic forwarding; never execute its action.

Run `node scripts/run-conformance.mjs --suite=vectors` after building, and
`node scripts/verdict-parity.mjs` for both hosts. Never generate answers from
either host. Update mode refuses the vectors suite.
