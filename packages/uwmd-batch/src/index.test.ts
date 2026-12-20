import { copyFile, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { parseUWFile, validateUWFile } from '@uwmd/verify';
import {
  buildUWMDFactTable,
  filterUWMDCollection,
  indexUWMDDirectory,
  projectUnderwritingQueue,
  summarizeUWMDCollection,
  UWMD_BATCH_INDEX_VERSION,
  UWMD_FACT_TABLE_VERSION,
  writeUWMDCollectionIndex,
  writeUWMDFactTable,
  type UWMDCollectionIndex,
} from './index.js';

const COLLECTION: UWMDCollectionIndex = {
  index_version: UWMD_BATCH_INDEX_VERSION,
  files_scanned: 4,
  valid_deals: 3,
  invalid_deals: 1,
  deals: [
    {
      path: 'a-office.uw.md', deal_id: 'a', deal_name: 'A', asset_class: 'office', deal_stage: 'screening',
      semantic_digest: 'sha256:a', valid: true, error_count: 0, warning_count: 1,
      flags: ['lease_roll'], blocking_flags: [], quick_metrics: { dscr_noi_dscr_debt_service: 'actual', dscr_noi: 1.3, ltv: 0.7 },
    },
    {
      path: 'b-multifamily.uw.md', deal_id: 'b', deal_name: 'B', asset_class: 'multifamily', deal_stage: 'full_underwrite',
      semantic_digest: 'sha256:b', valid: true, error_count: 0, warning_count: 3,
      flags: ['lease_roll'], blocking_flags: ['ofac_match'], quick_metrics: { dscr_noi_dscr_debt_service: 'actual', dscr_noi: 0.9, ltv: 0.8 },
    },
    {
      path: 'c-retail.uw.md', deal_id: 'c', deal_name: 'C', asset_class: 'retail', deal_stage: 'screening',
      semantic_digest: 'sha256:c', valid: true, error_count: 0, warning_count: 3,
      flags: [], blocking_flags: [], quick_metrics: { dscr_noi_dscr_debt_service: 'actual', dscr_noi: 1.1, ltv: 0.75 },
    },
    {
      path: 'z-invalid.uw.md', deal_id: null, deal_name: null, asset_class: null, deal_stage: null,
      semantic_digest: null, valid: false, error_count: 1, warning_count: 0,
      flags: [], blocking_flags: [], quick_metrics: {}, error: '[MISSING_UW_ENVELOPE] missing',
    },
  ],
};

describe('indexUWMDDirectory', () => {
  it('indexes a valid sparse record and its facts without inventing location data', async () => {
    const root = await mkdtemp(join(tmpdir(), 'uwmd-batch-sparse-'));
    try {
      const source = await readFile(join(process.cwd(), '../../docs/downloads/tutorials/quickstart.uwx.md'), 'utf8');
      expect(validateUWFile(parseUWFile(source)).issues.filter(issue => issue.severity === 'error')).toEqual([]);
      const file = join(root, 'sparse.uwx.md');
      await writeFile(file, source, 'utf8');
      const index = await indexUWMDDirectory(root);
      expect(index.valid_deals).toBe(1);
      expect(index.deals[0]).toMatchObject({ deal_id: 'uw_SYNTHETIC_QUICKSTART', valid: true, error_count: 0 });
      const facts = await buildUWMDFactTable(root);
      expect(facts.deals_included).toBe(1);
      expect(facts.deals_skipped).toEqual([]);
      expect(facts.rows.some(row => row.pointer === '/net_operating_income')).toBe(true);
      expect(facts.rows.every(row => row.semantic_digest === index.deals[0].semantic_digest)).toBe(true);
      expect(await readFile(file, 'utf8')).toBe(source);
    } finally {
      expect(root.startsWith(join(tmpdir(), 'uwmd-batch-sparse-'))).toBe(true);
      await rm(root, { recursive: true, force: true });
    }
  });

  it.each([
    ['absent city', (source: string) => source.replace(/^city:.*\n/m, '')],
    ['non-string city', (source: string) => source.replace(/^city:.*$/m, 'city: 17')],
    ['empty identity', (source: string) => source.replace(/^deal_id:.*$/m, 'deal_id: ""')],
  ])('still refuses an incomplete envelope: %s', async (_name, transform) => {
    const root = await mkdtemp(join(tmpdir(), 'uwmd-batch-envelope-'));
    try {
      const source = await readFile(join(process.cwd(), '../../docs/downloads/tutorials/quickstart.uwx.md'), 'utf8');
      await writeFile(join(root, 'refused.uwx.md'), transform(source), 'utf8');
      const index = await indexUWMDDirectory(root);
      expect(index.invalid_deals).toBe(1);
      expect(index.deals[0].error).toContain('MISSING_UW_ENVELOPE');
      expect((await buildUWMDFactTable(root)).deals_skipped).toHaveLength(1);
    } finally {
      expect(root.startsWith(join(tmpdir(), 'uwmd-batch-envelope-'))).toBe(true);
      await rm(root, { recursive: true, force: true });
    }
  });

  it('indexes parseable records with malformed input hashes as invalid and preserves projections', async () => {
    const root = await mkdtemp(join(tmpdir(), 'uwmd-batch-'));

    try {
      await copyFile(
        join(process.cwd(), '..', '..', 'examples', 'Parkview-Apts-Glendale-AZ.uwx.md'),
        join(root, 'parkview.uw.md'),
      );
      await writeFile(join(root, 'broken.uw.md'), '```uwmd json\nnot-json\n```', 'utf8');

      const index = await indexUWMDDirectory(root);
      expect(index.files_scanned).toBe(2);
      expect(index.valid_deals).toBe(0);
      expect(index.invalid_deals).toBe(2);
      expect(index.deals.find(deal => deal.path === 'parkview.uw.md')?.error_count).toBeGreaterThan(0);
      expect(index.deals.find((deal) => deal.path === 'parkview.uw.md')?.semantic_digest).toMatch(/^sha256:/);
      expect(index.deals.find((deal) => deal.path === 'parkview.uw.md')?.quick_metrics).toMatchObject({ dscr_noi: 1.109, dscr_noi_dscr_debt_service: 'amortizing-constant', debt_yield_noi_balance: 'loan-at-close' });

      const outputs = await writeUWMDCollectionIndex(index, join(root, 'out'));
      expect(JSON.parse(await readFile(outputs.json, 'utf8'))).toEqual(index);
      expect(await readFile(outputs.csv, 'utf8')).toContain('semantic_digest');
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

describe('batch workflow projections', () => {
  it('filters deterministically by asset class, stage, flag, and metric threshold', () => {
    expect(filterUWMDCollection(COLLECTION, { asset_class: ['office', 'retail'], deal_stage: 'screening' }).map((deal) => deal.path))
      .toEqual(['a-office.uw.md', 'c-retail.uw.md']);
    expect(filterUWMDCollection(COLLECTION, { flag: 'ofac_match' }).map((deal) => deal.path))
      .toEqual(['b-multifamily.uw.md']);
    expect(filterUWMDCollection(COLLECTION, { metric: { metric: 'dscr_noi', comparison: 'lt', value: 1 } }).map((deal) => deal.path))
      .toEqual(['b-multifamily.uw.md']);
    for (const metric of ['dscr', 'dscr_noi_dscr_debt_service']) {
      expect(filterUWMDCollection(COLLECTION, { metric: { metric, comparison: 'lt', value: 1 } })).toEqual([]);
    }
    expect(filterUWMDCollection(COLLECTION, { metric: { metric: 'ltv', comparison: 'gte', value: 0.75 } }).map((deal) => deal.path))
      .toEqual(['b-multifamily.uw.md', 'c-retail.uw.md']);
  });

  it('summarizes groups and flags while retaining invalid candidates', () => {
    const summary = summarizeUWMDCollection(COLLECTION);

    expect(summary).toMatchObject({ deals: 4, valid_deals: 3, invalid_deals: 1, error_count: 1, warning_count: 7 });
    expect(summary.by_asset_class).toEqual(expect.arrayContaining([
      expect.objectContaining({ key: 'office', deals: 1 }),
      expect.objectContaining({ key: '(unknown)', deals: 1, valid_deals: 0 }),
    ]));
    expect(summary.flags).toEqual([
      { flag: 'lease_roll', deals: 2, blocking: false },
      { flag: 'ofac_match', deals: 1, blocking: true },
    ]);
  });

  it('groups and filters by the stated asset_class id (RFC 0081 §5)', () => {
    const dc = (path: string, asset_class: string) => ({
      path, deal_id: path, deal_name: path, asset_class, deal_stage: 'screening',
      semantic_digest: `sha256:${path}`, valid: true, error_count: 0, warning_count: 0,
      flags: [], blocking_flags: [], quick_metrics: {},
    });
    const collection: UWMDCollectionIndex = {
      ...COLLECTION,
      files_scanned: 3,
      valid_deals: 3,
      invalid_deals: 0,
      deals: [dc('a.uwx.md', 'data_center'), dc('b.uwx.md', 'data_center'), dc('other.uwx.md', 'com.example.cold_storage')],
    };
    expect(summarizeUWMDCollection(collection).by_asset_class.map((g) => [g.key, g.deals])).toEqual([
      ['com.example.cold_storage', 1],
      ['data_center', 2],
    ]);
    expect(filterUWMDCollection(collection, { asset_class: 'data_center' }).map((d) => d.path))
      .toEqual(['a.uwx.md', 'b.uwx.md']);
    // A namespaced id is its own key; no builtin suffix is read into it.
    expect(filterUWMDCollection(collection, { asset_class: 'com.example.cold_storage' }).map((d) => d.path))
      .toEqual(['other.uwx.md']);
  });

  it('projects a reproducible queue that prioritizes blocking flags, then issues, then path', () => {
    const first = projectUnderwritingQueue(COLLECTION);
    const second = projectUnderwritingQueue(COLLECTION);

    expect(first).toEqual(second);
    expect(first.ordering).toBe('blocking_flags desc, error_count desc, warning_count desc, path asc');
    expect(first.deals.map((deal) => deal.path)).toEqual([
      'b-multifamily.uw.md', 'z-invalid.uw.md', 'c-retail.uw.md', 'a-office.uw.md',
    ]);
  });
});

describe('buildUWMDFactTable', () => {
  it('flattens every parseable deal to identity-prefixed fact rows and lists skips', async () => {
    const root = await mkdtemp(join(tmpdir(), 'uwmd-facts-'));
    try {
      await copyFile(
        join(process.cwd(), '..', '..', 'examples', 'Parkview-Apts-Glendale-AZ.uwx.md'),
        join(root, 'parkview.uw.md'),
      );
      await writeFile(join(root, 'broken.uw.md'), '```uwmd json\nnot-json\n```', 'utf8');

      const table = await buildUWMDFactTable(root);
      expect(table.fact_table_version).toBe(UWMD_FACT_TABLE_VERSION);
      expect(table.files_scanned).toBe(2);
      expect(table.deals_included).toBe(1);
      expect(table.deals_skipped).toHaveLength(1);
      expect(table.deals_skipped[0]?.path).toBe('broken.uw.md');
      expect(table.rows.length).toBeGreaterThan(0);

      const index = await indexUWMDDirectory(root);
      const parkview = index.deals.find((deal) => deal.path === 'parkview.uw.md');
      for (const row of table.rows) {
        expect(row.path).toBe('parkview.uw.md');
        expect(row.semantic_digest).toBe(parkview?.semantic_digest);
        expect(row.valid).toBe(false); // Authored shortened input hashes are now validation errors.
        expect(['annotation', 'meta', 'content', 'block-extra']).toContain(row.scope);
      }
      // A scalar business fact is addressable by (block_ref, scope, pointer).
      expect(
        table.rows.some((row) => row.scope === 'content' && row.json_type === 'number' && row.pointer !== ''),
      ).toBe(true);

      const again = await buildUWMDFactTable(root);
      expect(again).toEqual(table);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });

  it('writes JSONL that parses line-for-line plus a rowless manifest', async () => {
    const root = await mkdtemp(join(tmpdir(), 'uwmd-facts-out-'));
    try {
      await copyFile(
        join(process.cwd(), '..', '..', 'examples', 'Parkview-Apts-Glendale-AZ.uwx.md'),
        join(root, 'parkview.uw.md'),
      );
      const table = await buildUWMDFactTable(root);
      const files = await writeUWMDFactTable(table, join(root, 'out'));

      const lines = (await readFile(files.jsonl, 'utf8')).split('\n').filter((line) => line !== '');
      expect(lines).toHaveLength(table.rows.length);
      expect(JSON.parse(lines[0] ?? '')).toEqual(table.rows[0]);

      const manifest = JSON.parse(await readFile(files.manifest, 'utf8'));
      expect(manifest.row_count).toBe(table.rows.length);
      expect(manifest.rows).toBeUndefined();
      expect(manifest.fact_table_version).toBe(UWMD_FACT_TABLE_VERSION);
    } finally {
      await rm(root, { recursive: true, force: true });
    }
  });
});

it('includes parseable source facts with absent/null/mismatched metadata and findings', async () => {
  const packet = JSON.parse(await readFile(join(process.cwd(), '../../conformance/rfc-0089/integration-controls/source-fact-cases.json'), 'utf8'));
  const root = await mkdtemp(join(tmpdir(), 'uwmd-source-facts-'));
  try {
    for (const item of packet.cases) await writeFile(join(root, `${item.name}.uwx.md`), item.source, 'utf8');
    const table = await buildUWMDFactTable(root);
    expect(table.deals_included).toBe(3);
    expect(table.deals_skipped).toEqual([]);
    for (const item of packet.cases) {
      const rows = table.rows.filter(row => row.path === `${item.name}.uwx.md`);
      expect(rows.length).toBeGreaterThan(0);
      expect(rows.every(row => row.valid === (item.name === 'absent'))).toBe(true);
      expect(rows.some(row => row.pointer === '/total_units' && row.value_json === '1')).toBe(true);
      expect(rows.some(row => row.scope === 'meta')).toBe(item.meta_present);
    }
  } finally { await rm(root, {recursive: true, force: true}); }
});
