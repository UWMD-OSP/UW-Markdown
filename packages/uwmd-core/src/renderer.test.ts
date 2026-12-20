// Renderer tests - verifies public render() output contracts.

import { readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { evaluateCalc, parseUWFile, validateUWFile, encodeUWCSVZip, decodeUWCSVZip, toUWEnvelope, fromUWEnvelope } from '@uwmd/verify';
import type { UWBlock } from '@uwmd/verify';
import { render, UnsupportedRenderFormatError, type RenderOptions } from './renderer.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const FIXTURE_PATH = resolve(
  __dirname,
  '../../../conformance/documents/fixtures/01-minimal-screening.uwx.md',
);

function loadFixture() {
  return parseUWFile(readFileSync(FIXTURE_PATH, 'utf-8'));
}

describe('render', () => {
  it.each([
    { name: 'reordered', years: [3, 1], labels: ['3', '1'] },
    { name: 'sparse', years: [2, 7], labels: ['2', '7'] },
    { name: 'duplicate', years: [1, 1], labels: ['1', '1'] },
    { name: 'missing', years: [undefined], labels: ['n/a'] },
    { name: 'sequential', years: [1, 2], labels: ['1', '2'] },
  ])('preserves authored $name cash-flow rows and period results', ({ years, labels }) => {
    const parsed = loadFixture();
    const template = parsed.sections['property'] as UWBlock;
    const flows = years.map((year, index) => ({
      ...(year === undefined ? {} : { year }),
      noi: (index + 1) * 100,
      net_cash_flow_levered: (index + 1) * 10,
    }));
    parsed.sections['dcf'] = {
      ...template,
      annotation: { ...template.annotation, section: 'dcf' },
      content: { annual_cash_flows: flows },
    };
    const before = structuredClone(parsed);
    const diagnostics = validateUWFile(parsed);
    const calculation = () => evaluateCalc(
      { id: 'year-label-control', label: 'Year label control', formula: 'dcf.annual_cash_flows@Y1.noi', deterministic: true },
      { parsed, prior_results: {}, locale: 'en-US' },
    );
    const calculated = calculation();
    const result = render(parsed, { format: 'chat' });
    expect(result.content.split('\n').filter((line) => line.startsWith('  Yr'))).toEqual(
      labels.map((label, index) => `  Yr${label}: NOI=$${(index + 1) * 100} | NCF(L)=$${(index + 1) * 10}`),
    );
    expect(parsed).toEqual(before);
    expect(validateUWFile(parsed)).toEqual(diagnostics);
    expect(calculation()).toEqual(calculated);
  });

  it('preserves the malformed-period fixture and its diagnostics while exposing source years', () => {
    const path = resolve(__dirname, '../../../conformance/documents/fixtures/13-period-identities.uwx.md');
    const raw = readFileSync(path, 'utf-8');
    const parsed = parseUWFile(raw);
    const before = structuredClone(parsed);
    const findings = validateUWFile(parsed);
    const result = render(parsed, { format: 'chat' });
    expect(result.content.split('\n').filter((line) => line.startsWith('  Yr'))).toEqual([
      '  Yr1: NOI=$100 | NCF(L)=n/a',
      '  Yr1: NOI=$101 | NCF(L)=n/a',
      '  Yrn/a: NOI=$300 | NCF(L)=n/a',
    ]);
    expect(result.content).toContain('[WARNING] PS-01');
    expect(result.content).toContain('[ERROR] PS-02');
    expect(result.content).toContain('[WARNING] PS-03');
    expect(parsed).toEqual(before);
    expect(validateUWFile(parsed)).toEqual(findings);
    expect(readFileSync(path, 'utf-8')).toBe(raw);
  });

  it('renders json without superseded history by default', () => {
    const parsed = parseUWFile(`---
uw_version: "3.0"
deal_id: "uw_2026_RENDER"
deal_name: "Renderer Fixture"
created: "2026-01-01T00:00:00Z"
last_modified: "2026-01-02T00:00:00Z"
property_address: "1 Render Way"
city: "Phoenix"
state: "AZ"
zip: "85001"
asset_class: multifamily
---

\`\`\`json uw:section=property source=manual ts=2026-01-01T00:00:00Z v=1 superseded=true confidence=medium
{
  "_meta": {
    "section": "property",
    "provenance": {
      "source": "manual",
      "actor": "user",
      "agent_id": null,
      "agent_version": null,
      "timestamp": "2026-01-01T00:00:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "medium",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": true
    }
  },
  "total_units": 12
}
\`\`\`

\`\`\`json uw:section=property source=manual ts=2026-01-02T00:00:00Z v=2 confidence=high
{
  "_meta": {
    "section": "property",
    "provenance": {
      "source": "manual",
      "actor": "user",
      "agent_id": null,
      "agent_version": null,
      "timestamp": "2026-01-02T00:00:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 2,
      "superseded": false
    }
  },
  "total_units": 24
}
\`\`\`
`);

    const output = JSON.parse(render(parsed, { format: 'json' }).content);

    expect(output.frontmatter.deal_id).toBe('uw_2026_RENDER');
    expect(output.sections.property.total_units).toBe(24);
    expect(output.superseded).toBeUndefined();
  });

  it('renders superseded history when requested for json', () => {
    const parsed = parseUWFile(`---
uw_version: "3.0"
deal_id: "uw_2026_RENDER"
deal_name: "Renderer Fixture"
created: "2026-01-01T00:00:00Z"
last_modified: "2026-01-02T00:00:00Z"
property_address: "1 Render Way"
city: "Phoenix"
state: "AZ"
zip: "85001"
asset_class: multifamily
---

\`\`\`json uw:section=property source=manual ts=2026-01-01T00:00:00Z v=1 superseded=true confidence=medium
{
  "_meta": {
    "section": "property",
    "provenance": {
      "source": "manual",
      "actor": "user",
      "agent_id": null,
      "agent_version": null,
      "timestamp": "2026-01-01T00:00:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "medium",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": true
    }
  },
  "total_units": 12
}
\`\`\`

\`\`\`json uw:section=property source=manual ts=2026-01-02T00:00:00Z v=2 confidence=high
{
  "_meta": {
    "section": "property",
    "provenance": {
      "source": "manual",
      "actor": "user",
      "agent_id": null,
      "agent_version": null,
      "timestamp": "2026-01-02T00:00:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 2,
      "superseded": false
    }
  },
  "total_units": 24
}
\`\`\`
`);

    const output = JSON.parse(render(parsed, { format: 'json', includeSuperseded: true }).content);

    expect(output.superseded.property).toHaveLength(1);
    expect(output.superseded.property[0].total_units).toBe(12);
  });

  it('renders csv with raw numeric cells and percent values scaled to display units', () => {
    const parsed = loadFixture();
    const result = render(parsed, { format: 'csv' });
    const [headerLine, rowLine] = result.content.split('\n');

    expect(result.format).toBe('csv');
    expect(headerLine).toContain('deal_id,deal_name,address');
    expect(rowLine).toContain('TEST-MIN-001,"Minimal Screening Fixture","100 Test Lane"');
    expect(rowLine).toContain('10000000,7500000,2500000,600000,1.2500,actual');
  });

  it('renders a markdown summary with validation and readiness sections', () => {
    const parsed = loadFixture();
    const result = render(parsed, { format: 'summary' });

    expect(result.format).toBe('summary');
    expect(result.content).toContain('# Minimal Screening Fixture');
    expect(result.content).toContain('| Purchase Price | $10,000,000 |');
    expect(result.content).toContain('## Validation');
    expect(result.content).toContain('## Stage Readiness');
    expect(result.estimatedTokens).toBeGreaterThan(0);
  });

  // Issue #410: structured key risks rendered as "[object Object]".
  it('renders structured and plain key risks readably in chat output', () => {
    const path = resolve(__dirname, '../../../examples/parkview-reviewed.uwx.md');
    const parsed = parseUWFile(readFileSync(path, 'utf-8'));
    const line = render(parsed, { format: 'chat' }).content
      .split('\n')
      .find((l) => l.startsWith('Key Risks:'));
    expect(line).toBeDefined();
    expect(line).not.toContain('[object Object]');
    expect(line).toMatch(/^Key Risks: high: DSCR \(amortizing\) of 1\.109x/);

    const risk = parsed.sections['risk_assessment'] as UWBlock;
    risk.content = { key_risks: ['Plain text risk', { id: 'KR-09' }, { severity: 'low' }, 42] };
    expect(render(parsed, { format: 'chat' }).content).toContain('Key Risks: Plain text risk; KR-09\n');
  });

  it('renders chat output and truncates when the token budget is exceeded', () => {
    const parsed = loadFixture();
    const result = render(parsed, { format: 'chat', maxTokens: 40 });

    expect(result.format).toBe('chat');
    expect(result.truncated).toBe(true);
    expect(result.content).toContain('[TRUNCATED');
    expect(result.estimatedTokens).toBeGreaterThan(40);
  });

  // Issue #494: an unknown format was a bare Error, printed as a stack trace.
  it('refuses an unknown format with the typed error', () => {
    const format = 'bogus' as unknown as RenderOptions['format'];
    expect(() => render(loadFixture(), { format })).toThrowError(
      expect.objectContaining({ code: 'UNSUPPORTED_RENDER_FORMAT', format: 'bogus' }),
    );
    expect(() => render(loadFixture(), { format })).toThrowError(/Supported formats: json, csv, chat, summary/);
  });

  it('fails explicitly for formats that require dedicated pipelines', () => {
    const parsed = loadFixture();

    for (const format of ['pdf', 'docx'] as const) {
      expect(() => render(parsed, { format })).toThrowError(UnsupportedRenderFormatError);

      try {
        render(parsed, { format });
      } catch (error) {
        expect(error).toMatchObject({ code: 'UNSUPPORTED_RENDER_FORMAT', format });
      }
    }
  });
});

// ─── RFC 0027 — the class's own size in every read model ─────────────────────

const officeDoc = `---
uw_version: "3.0"
deal_id: "uw_2026_OFFICE"
deal_name: "Office Size Fixture"
created: "2026-08-25T00:00:00Z"
last_modified: "2026-08-25T00:00:00Z"
property_address: "42 Palisade Wash Rd"
city: "Phoenix"
state: "AZ"
zip: "85012"
asset_class: office
---

\`\`\`json uw:section=property source=manual ts=2026-08-25T00:00:00Z v=1 confidence=high
{
  "_meta": {
    "section": "property",
    "provenance": {
      "source": "manual",
      "actor": "user",
      "agent_id": null,
      "agent_version": null,
      "timestamp": "2026-08-25T00:00:00Z",
      "notes": null
    },
    "quality": {
      "confidence": "high",
      "human_review_required": false,
      "flags": [],
      "partial": false,
      "provisional": false
    },
    "lifecycle": {
      "revision": 1,
      "superseded": false
    }
  },
  "rentable_square_feet": 42500,
  "year_built": 1998
}
\`\`\`
`;

describe('render — size intensives (RFC 0027)', () => {
  it('csv appends size_basis/size_quantity and keeps total_units in place', () => {
    const parsed = parseUWFile(officeDoc);
    const [headerLine, rowLine] = render(parsed, { format: 'csv' }).content.split('\n');

    expect(headerLine!.endsWith('recommendation,size_basis,size_quantity')).toBe(true);
    expect(rowLine!.endsWith(',rentable_square_feet,42500')).toBe(true);
    // total_units keeps its column, empty for a class that has none
    const headers = headerLine!.split(',');
    const cells = rowLine!.split(',');
    expect(cells[headers.indexOf('total_units')]).toBe('');
  });

  // Issue #489: a comma or quote in a text field shifted every later column.
  it('csv escapes commas and quotes so the row keeps one field per header', () => {
    const parsed = parseUWFile(officeDoc);
    parsed.frontmatter.deal_name = 'Test "Q" Deal';
    parsed.frontmatter.city = 'Mesa, North';
    const [headerLine, rowLine] = render(parsed, { format: 'csv' }).content.split('\n');
    expect(rowLine).toContain('"Test ""Q"" Deal"');
    expect(rowLine).toContain(',"Mesa, North",');
    // RFC 4180 split: commas outside quotes separate fields.
    const cells = rowLine!.match(/("([^"]|"")*"|[^,]*)(,|$)/g)!.slice(0, -1).map((c) => c.replace(/,$/, ''));
    const headers = headerLine!.split(',');
    expect(cells).toHaveLength(headers.length);
    expect(cells[headers.indexOf('asset_class')]).toBe('office');
  });

  it('csv states the multifamily size as total_units, value unchanged', () => {
    const parsed = parseUWFile(officeDoc.replace('asset_class: office', 'asset_class: multifamily')
      .replace('"rentable_square_feet": 42500', '"total_units": 48'));
    const [headerLine, rowLine] = render(parsed, { format: 'csv' }).content.split('\n');
    const headers = headerLine!.split(',');
    const cells = rowLine!.split(',');
    expect(cells[headers.indexOf('size_basis')]).toBe('total_units');
    expect(cells[headers.indexOf('size_quantity')]).toBe(cells[headers.indexOf('total_units')]);
  });

  it('summary header states a non-multifamily class\'s size', () => {
    const content = render(parseUWFile(officeDoc), { format: 'summary' }).content;
    expect(content).toContain('· 42,500 RSF');
  });

  it('chat property block states a non-multifamily class\'s size', () => {
    const content = render(parseUWFile(officeDoc), { format: 'chat' }).content;
    expect(content).toContain('Size: 42,500 RSF (rentable_square_feet)');
  });

  it('no drift: multifamily summary and chat carry no separate size term', () => {
    // Multifamily's primary is total_units, which these renderings already
    // state — RFC 0027 must not change a single multifamily byte.
    const parsed = loadFixture();
    const summary = render(parsed, { format: 'summary' }).content;
    const chat = render(parsed, { format: 'chat' }).content;
    expect(summary).not.toContain('RSF');
    expect(summary).not.toMatch(/·\s+\d[\d,]*\s+Units/);
    expect(chat).not.toContain('Size:');
  });
});

// ─── Format §4.5 — the chat NOI block reads the stated paths ─────────────────
//
// §4.5 places the NOI lines under `income` / `expenses` and states each money
// line as `{ value, ... }`. The chat block read top-level keys that no §4.5
// document carries, so a fully stated model rendered GPR, EGI and OpEx as n/a.

function noiDoc(content: Record<string, unknown>): string {
  const meta = '"_meta": { "section": "noi_model", "provenance": { "source": "manual", "actor": "user", "agent_id": null, "agent_version": null, "timestamp": "2026-10-01T00:00:00Z", "notes": null }, "quality": { "confidence": "high", "human_review_required": false, "flags": [] }, "lifecycle": { "revision": 1, "superseded": false } }';
  return `---
uw_version: "3.0"
deal_id: "uw_2026_NOI"
deal_name: "NOI Read Fixture"
created: "2026-10-01T00:00:00Z"
last_modified: "2026-10-01T00:00:00Z"
property_address: "45 Spec Way"
city: "Phoenix"
state: "AZ"
zip: "85001"
asset_class: multifamily
---

\`\`\`json uw:section=noi_model source=manual ts=2026-10-01T00:00:00Z v=1 confidence=high
{ ${meta}, ${JSON.stringify(content).slice(1, -1)} }
\`\`\`
`;
}

/** The chat NOI block's lines, heading excluded. */
function chatNoiLines(parsed: ReturnType<typeof parseUWFile>): string[] {
  const content = render(parsed, { format: 'chat' }).content;
  const start = content.indexOf('## NOI MODEL');
  expect(start, 'NOI block present').toBeGreaterThanOrEqual(0);
  return content.slice(start).split('\n\n')[0]!.split('\n').slice(1);
}

/** A §4.5-shaped model. Every figure is stated; the renderer derives none. */
const SPEC_NOI = {
  underwriting_basis: 'stabilized',
  income: {
    gross_potential_rent: { value: 1000000, source: 'rent_roll', per_unit_monthly: null, per_sqft_annually: null, rationale: null },
    vacancy_credit_loss: { value: 50000, rate_applied: 0.05, source: 'underwritten', vs_t12_actual: null, vs_submarket_avg: null, rationale: null },
    concessions: { value: 0, rationale: null },
    loss_to_lease: { value: 0, rationale: null },
    other_income: { value: 20000, vs_t12: null, non_recurring_excluded: null, breakdown: {} },
    effective_gross_income: 970000,
  },
  expenses: {
    real_estate_taxes: { value: 150000, per_unit: null, source: 'actual' },
    total_operating_expenses: 400000,
    expense_ratio: 0.4124,
  },
  net_operating_income: 570000,
};

describe('render — chat NOI block reads Format §4.5 paths', () => {
  it('renders GPR, vacancy, other income, EGI, OpEx, NOI and the ratio from their §4.5 paths', () => {
    expect(chatNoiLines(parseUWFile(noiDoc(SPEC_NOI)))).toEqual([
      'GPR: $1,000,000',
      'Vacancy Loss: $50,000 (5.00%)',
      'Other Income: $20,000',
      'EGI: $970,000',
      'Total OpEx: $400,000',
      'NOI: $570,000',
      'OpEx Ratio: 0.4124',
    ]);
  });

  it('renders a structured money line as its numeric value, never the object', () => {
    const lines = chatNoiLines(parseUWFile(noiDoc(SPEC_NOI)));
    for (const prefix of ['GPR:', 'Vacancy Loss:', 'Other Income:']) {
      const line = lines.find((l) => l.startsWith(prefix))!;
      expect(line, prefix).not.toContain('[object Object]');
      expect(line, prefix).not.toMatch(/: n\/a/);
    }
  });

  it('renders the document §4.5 conformance fixture with its stated figures', () => {
    const parsed = parseUWFile(readFileSync(
      resolve(__dirname, '../../../conformance/documents/fixtures/02-full-multifamily.uwx.md'),
      'utf-8',
    ));
    expect(chatNoiLines(parsed)).toEqual([
      'GPR: $655,200',
      'Vacancy Loss: $45,864 (7.00%)',
      'Other Income: $21,600',
      'EGI: $630,936',
      'Total OpEx: $234,301',
      'NOI: $396,635',
      'OpEx Ratio: 0.3713',
    ]);
  });

  it('derives no ratio from §4.5 totals: an unstated expense_ratio renders n/a', () => {
    const { expense_ratio: _omitted, ...expenses } = SPEC_NOI.expenses;
    const lines = chatNoiLines(parseUWFile(noiDoc({ ...SPEC_NOI, expenses })));
    expect(lines).toContain('EGI: $970,000');
    expect(lines).toContain('Total OpEx: $400,000');
    expect(lines).toContain('OpEx Ratio: n/a');
  });

  it('reads a bare number stated at a §4.5 object path as stated', () => {
    const income = { ...SPEC_NOI.income, other_income: 20000 };
    expect(chatNoiLines(parseUWFile(noiDoc({ ...SPEC_NOI, income })))).toContain('Other Income: $20,000');
  });
});

// Compatibility only: the top-level keys the chat block read before it
// followed §4.5. They are consulted only when the §4.5 path is absent.

const LEGACY_NOI = {
  gross_potential_rent: 800000,
  vacancy_loss: 40000,
  vacancy_rate: 0.05,
  other_income: 10000,
  effective_gross_income: 770000,
  total_operating_expenses: 300000,
  net_operating_income: 470000,
};

describe('render — chat NOI reads only the §4.5 paths (RFC 0081 §7)', () => {
  it('never reads the pre-§4.5 top-level keys or derives a ratio from them', () => {
    const lines = chatNoiLines(parseUWFile(noiDoc(LEGACY_NOI)));
    expect(lines.filter((line) => !line.startsWith('NOI:')).every((line) => line.includes('n/a'))).toBe(true);
    expect(lines).toContain('NOI: $470,000');
  });

  it('renders the stated §4.5 values when both shapes are present', () => {
    // Both shapes present with different figures: §4.5 wins on every line.
    const lines = chatNoiLines(parseUWFile(noiDoc({ ...LEGACY_NOI, ...SPEC_NOI, opex_ratio: 0.9 })));
    expect(lines).toEqual([
      'GPR: $1,000,000',
      'Vacancy Loss: $50,000 (5.00%)',
      'Other Income: $20,000',
      'EGI: $970,000',
      'Total OpEx: $400,000',
      'NOI: $570,000',
      'OpEx Ratio: 0.4124',
    ]);
  });
});


describe('CSV chat source/uses regression #538', () => {
  it('renders a fresh synthetic source/uses model through the CSV ZIP reader without coercing nested objects', async () => {
    const source = readFileSync(resolve(__dirname, '../../../conformance/rfc-0089/fixtures/complete-current.uwx.md'), 'utf8');
    const original = parseUWFile(source);
    const envelope = toUWEnvelope(original);
    const decoded = fromUWEnvelope(await decodeUWCSVZip(await encodeUWCSVZip(envelope)));
    const before = JSON.stringify(decoded);
    const result = render(decoded, { format: 'chat' });
    expect(result.content).toBe(render(original, { format: 'chat' }).content);
    expect(JSON.stringify(decoded)).toBe(before);
    expect(result.content).not.toContain('[object Object]');
      expect(result.content).toMatch(/Closing Costs: (?:USD |\$)139,000/);
      expect(result.content).toMatch(/Loan: (?:USD |\$)5,040,000/);
      expect(result.content).toMatch(/Other Reserves: (?:USD |\$)5,000/);
  });
});


describe('partial native and auxiliary render boundaries', () => {
  it('retains populated auxiliary and extension blocks in JSON without altering source metadata', () => {
    const parsed = loadFixture();
    const template = parsed.sections['property'] as UWBlock;
    parsed.pipeline_log = [structuredClone(template)];
    parsed.custom_calculations = [structuredClone(template)];
    parsed.custom_scenarios = [structuredClone(template)];
    parsed.extensions['x_qa_render'] = { mode: 'single', block: structuredClone(template) };
    const before = structuredClone(parsed);
    const result = JSON.parse(render(parsed, { format: 'json', includeSuperseded: true }).content);
    expect(result.pipeline_log).toEqual([template.content]);
    expect(result.custom_calculations).toEqual([template.content]);
    expect(result.custom_scenarios).toEqual([template.content]);
    expect(result.extensions.x_qa_render.block).toEqual(template.content);
    expect(parsed).toEqual(before);
  });

  it('shows partial source rows and warnings while chat elides only middle rows', () => {
    const parsed = loadFixture();
    const template = parsed.sections['property'] as UWBlock;
    const section = (id: string, content: Record<string, unknown>): UWBlock => ({
      ...structuredClone(template), annotation: { section: id, variant: 'base' }, content,
    });
    const dates = ['2026-01-01', '2026-02-01', '2026-03-01', '2026-04-01', '2026-05-01', '2026-06-01', '2026-07-01', '2026-08-01'];
    parsed.sections['lease_up_schedule'] = { base: section('lease_up_schedule', {
      period_granularity: 'monthly', schedule: dates.map(period => ({ period, occupied_sf: 0, rent_revenue: 0, net_cash_flow: 0 })),
    }) };
    parsed.sections['cash_flow_series'] = { base: section('cash_flow_series', {
      day_count: 'actual/365f', series: dates.map(date => ({ date, amount: 0, kind: 'operating', label: 'Synthetic source row' })),
    }) };
    parsed.sections['stress_tests'] = section('stress_tests', { scenarios: [{ name: 'QA-null-stress', dscr: null, irr: null, passes_policy: false }] });
    parsed.frontmatter.flags = ['qa_partial_source'];
    parsed.frontmatter.blocking_flags = ['qa_requires_review'];
    const before = structuredClone(parsed);
    const diagnostics = validateUWFile(parsed);
    const summary = render(parsed, { format: 'summary' }).content;
    expect(summary).toContain('qa_partial_source');
    expect(summary).toContain('qa_requires_review');
    for (const date of dates) expect(summary).toContain(date);
    expect(summary).toContain('Lease-Up Schedule');
    const chat = render(parsed, { format: 'chat' }).content;
    expect(chat).toContain('2 middle periods elided');
    expect(chat).toContain('2 middle flows elided');
    expect(chat).toContain('QA-null-stress');
    expect(chat).not.toContain('2026-04-01:');
    expect(chat).not.toContain('2026-05-01:');
    expect(chat).toContain('2026-01-01:');
    expect(chat).toContain('2026-08-01:');
    expect(parsed).toEqual(before);
    expect(validateUWFile(parsed)).toEqual(diagnostics);
  });
});
