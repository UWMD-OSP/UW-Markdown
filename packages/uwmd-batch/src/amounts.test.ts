import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { expect, it, vi } from 'vitest';
import { indexUWMDDirectory, writeUWMDCollectionIndex, UWMD_BATCH_INDEX_VERSION } from './index.js';
it('preserves every projected quick metric in collection CSV', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'synthetic-amounts-'));
  try {
    const outputs = await writeUWMDCollectionIndex({ index_version: UWMD_BATCH_INDEX_VERSION, files_scanned: 1, valid_deals: 1, invalid_deals: 0, deals: [{
      path: 'synthetic.uwx.md', deal_id: 'uw_SYNTHETIC', deal_name: 'Synthetic', asset_class: 'multifamily', deal_stage: 'screening', semantic_digest: null,
      valid: true, error_count: 0, warning_count: 0, flags: [], blocking_flags: [], quick_metrics: { purchase_price: 123.45, loan_amount: 0 },
    }] }, dir);
    const csv = await readFile(outputs.csv, 'utf8');
    expect(csv).toContain('"{""purchase_price"":123.45,""loan_amount"":0}"');
    expect(csv).not.toContain('[object Object]');
  } finally { await rm(dir, { recursive: true, force: true }); }
});

it('keeps documented summary metric selection quiet', async () => {
  const dir = await mkdtemp(join(tmpdir(), 'synthetic-summary-'));
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    await writeFile(join(dir, 'synthetic.uwx.md'), '---\nuw_version: "3.0"\ndeal_id: uw_SYNTHETIC\ndeal_name: Synthetic\ncreated: "2026-01-01"\nlast_modified: "2026-01-01"\nasset_class: multifamily\nproperty_address: ""\ncity: ""\nstate: ""\nzip: ""\nquick_metrics:\n  dscr: 1.25\n  debt_yield: 0\n---\n');
    const index = await indexUWMDDirectory(dir);
    expect(index.deals[0].quick_metrics).toEqual({});
    expect(warning).not.toHaveBeenCalled();
  } finally { warning.mockRestore(); await rm(dir, { recursive: true, force: true }); }
});

it('does not warn about summary selection across the entire example collection', async () => {
  const warning = vi.spyOn(console, 'warn').mockImplementation(() => {});
  try {
    const index = await indexUWMDDirectory(fileURLToPath(new URL('../../../examples', import.meta.url)));
    expect(index.files_scanned).toBe(40); // 36 structured records and four Lite inputs/views.
    expect(warning).not.toHaveBeenCalled();
  } finally { warning.mockRestore(); }
});
