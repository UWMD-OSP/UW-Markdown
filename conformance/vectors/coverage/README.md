# Coverage vectors

Each entry in `cases.json` edits `office.uwx.md` by exact text replacement and
lists expected checks as `[state, computed, code]`. `null` leaves `computed`
open. With `complete`, the listed paths are the whole check list. Expected
figures are worked by hand from the fixture, never copied from either host.

## When the operating composition check runs

Format §4.5 step 1 says: "With incomplete detail list gaps, mark composition
unverifiable and use stated B conditionally when available." An unstated B
therefore limits only the conditional use, never the list of gaps. In
`noi_model`, `sizing_metrics.inplace` and each `stress_dscr` shock, a
multifamily object is checked when it states any of:

- `expenses`
- `net_operating_income`
- `net_cash_flow`

The result is at `expenses/operating_ex_reserves`, even when that field is
absent. Other income classes may state B without a composition claim, so
partial detail alone gives them no such check.

## Refused records

An assessment of a record refused at admission reports the refusal and an empty
check list. Cases with `direct` also call the claim engine past admission, to
hold its arithmetic and diagnostics equal in both hosts. That call is a test
boundary, not a verdict on the record.

`coverage-retired-inplace`, `coverage-retired-shock` and
`coverage-local-bad-amount` are admission-only by design: they assert the
refusal code and the empty list, and claim nothing about individual figures.

Run `node scripts/verdict-parity.mjs` for both hosts after building.
