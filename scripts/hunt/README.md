# Differential hunter

Two implementations of the base Verifier live in this repository: the
reference library (`packages/uwmd-verify`) and the independent Python host
(`implementations/python`). The hunter runs both on the same seeded documents
and reports every place where they answer differently. It is development
evidence beside the conformance corpus; it adds no normative case.

```bash
npm run build          # the reference host imports dist/
npm run hunt           # short run, bounded by count and deadline; exit 1 on a difference the ledger does not list
npm run hunt:long      # long run by hand: -- --seconds 1800 --seed 7 --out <directory>
npm run hunt:bench     # documents per second: command line against long-running hosts
node scripts/hunt/hunt.mjs --doc 7:1234   # print document 1234 of seed 7
```

## What it does

1. **Generates.** Each document starts from the tracked example of one of the
   twelve property classes, receives changes that must not move a verdict
   (member order, spacing, line endings, prose, notes, retired history) and,
   for three documents in four, one to three small mutations: a member
   missing, null or of another type, another unit, a sign, a boundary value, a
   rounding tie, retired and variant blocks, repeated ids and names, odd
   dates, Unicode, line endings and stray bytes, reordered members, very large
   and very small decimals, other number spellings, and text that is not JSON
   or not the YAML subset. The same seed and index always give the same bytes.
   The generator computes no financial figure; it changes spellings.
2. **Runs both hosts as long-running workers** (`ts_worker.mjs`,
   `py_worker.py`). Each worker answers the ten portable commands (`parse`,
   `assess`, `validate`, `verify-metrics`, `verify-cash-flows`,
   `verify-capital-stack`, `verify-lease-up`, `verify-waterfall`,
   `verify-reserve-accounts`, `verify-reserve-draws`) for a document in
   milliseconds. `--bench` measures the rate against one process per command
   and checks that both paths give the same answers.
3. **Compares** refusals, exit status, states, check ids, codes, paths,
   computed and stated values and every finding with its location. Narrative
   text and the order of coded lists are not compared. Each difference gets a
   name that is the same for every document showing it. The status and exit of
   `validate` are named only when they do not follow from the findings and the
   binding state of the host that reports them; otherwise those members name
   the difference.
4. **Shrinks** one document per named difference to the smallest one that
   still shows it, and writes it under `--out`.
5. **Checks laws that need one host only** (`laws.mjs`): the written form of a
   record is stable and keeps its verdict; JSON, XML and CSV carry a record
   there and back; an edit that restates what is there moves no verdict and no
   other byte; every pack calculation equals its emitted Excel formula; a
   verified figure changed by one unit of its comparison place is no longer
   verified, in either host. The main loop adds: a change that should not
   matter moves no verdict, in either host.

## The ledger

`known-differences.json` lists the differences that are known and open, each
with a note saying why, and the kinds of law violation that await a ruling. A
run fails on a confirmed difference or a law violation that is not listed. After
a repair, remove the entry; `--update-ledger` adds what a run confirmed and is
for a deliberate review only. The short run is bounded by count and a deadline;
a slower run may stop before reaching the requested count. The long run is
bounded by time.

The ledger retains 83 observations. Each note names the draft RFC that holds the
open question, with an example document. The 20 entries that change a state, a
verdict or the shape of an answer are report-only (`suppress: false`); they
cannot hide a new failure, so a seed that meets one exits 1. New assessment
numeric signatures include both check identities, paths and actual values and
are never listed. A successful run establishes only that no unlisted or report-only
signature was confirmed; it does not establish host agreement.

## Reading a result

A difference is not a verdict on which host is right. Decide that from the
accepted Format and Protocol text; where the text decides, repair the host
and add a shared vector under `conformance/vectors/`. Where it does not, the
question goes to the maintainers.

The Python worker parses a document once for all ten commands. Every reported
difference is confirmed again with a fresh parse per command.
