# @uwmd/report

The report prints the selected `noi_model` income/expense statement using its
fixed line list. One note and one console warning list omitted nonzero lines
with source paths and unrounded amounts. Totals, subtotals, ratios, per-unit
figures, alternate views, zeros and fields outside that statement are excluded.
Stated totals remain unchanged, including omitted lines wherever those totals
include them. Console warnings go to stderr on the command line.

PDF pipeline for the `.uw.md` **lender package** (starter renderer reference §7.1) and **credit memo**
(§7.2). The HTML itself is rendered deterministically by `@uwmd/core`'s
`renderReportHtml` — this package only adds the headless-Chromium print step.

```bash
uwmd-report deal.uwx.md                      # → deal.pdf (tier from frontmatter)
uwmd-report deal.uwx.md --tier screener       # lender package
uwmd-report deal.uwx.md --tier analyst        # credit memo
uwmd-report deal.uwx.md --format html         # → deal.report.html, no browser needed
```

## Requirements

Node 20 or later. `playwright-core` refuses older runtimes, and the CLI loads
it for every format, including `--format html`.

## Browser resolution

`playwright-core` is used **without** a bundled browser download. At runtime the
pipeline tries, in order:

1. `--browser <path>` or the `UWMD_REPORT_BROWSER` env var
2. system **Chrome**
3. system **Edge** (always present on Windows 10/11)
4. a Playwright-managed Chromium (if you ran `npx playwright install chromium`)

If none is found you get a `BrowserNotFoundError` with instructions —
`--format html` always works without a browser (print it from any browser for
an identical PDF; the print stylesheet is embedded).

## Library use

```ts
import { parseUWFile } from '@uwmd/core';
import { generateReport } from '@uwmd/report';

const parsed = parseUWFile(source);
const { bytes, report } = await generateReport(parsed, { tier: 'analyst' });
// bytes = PDF; report.sectionsRendered / sectionsSkipped tell you what's in it
```

All financial numbers in the report are read from the file (calc-engine
outputs); nothing is recomputed at render time.
