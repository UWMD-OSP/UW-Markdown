import { runProcess as spawnCli } from '../../../test/cli.mjs';
import { existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

// These tests exercise built executables, stdout/stderr and exit codes.
vi.setConfig({ testTimeout: 30_000, hookTimeout: 30_000 });

const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const bin = resolve(root, 'packages/uwmd-cli/bin/uwmd.mjs');
// This newly issued receipt scenario explicitly states the selected price basis.
const fixture = readFileSync(resolve(root, 'conformance/receipts/issue/01-uwx-multifamily/deal.uwx.md'), 'utf8').replace('"loan_amount":', '"ltv_basis":"purchase-price","loan_amount":');
// $1,380,000 / $1,092,000 = 1.2637; / $15,600,000 = 0.088462.
// Explicit zero provisions make both numerators equal without inferring a basis.
const period = '"coverage_period":{"start":"2028-01-01","end_exclusive":"2029-01-01","point_in_time":"closing"},';
const covered = fixture.replace('quick_metrics:', `conventions:
  reserves_placement: below-noi
quick_metrics:
  dscr_noi: 1.2637
  dscr_noi_dscr_debt_service: actual
  dscr_ncf: 1.2637
  dscr_ncf_dscr_debt_service: actual
  debt_yield_noi: 0.088462
  debt_yield_noi_balance: loan-at-close
  debt_yield_ncf: 0.088462
  debt_yield_ncf_balance: loan-at-close`)
  .replace('"net_operating_income":', `${period}"income":{"effective_gross_income":2400000},
    "expenses":{"operating_ex_reserves":1020000,"replacement_reserves":{"value":0},
      "ti_lc":{"value":0},"recurring_capital_expenditures":{"value":0}},"net_operating_income":`)
  .replace('"annual_debt_service":', `${period}"annual_debt_service":`);
const partial = covered.replace(/```json uw:section=sources_uses[^\n]*\r?\n[\s\S]*?```/, '');
const issuedAt = '2026-08-09T00:00:00Z';

function cli(...args: string[]) {
  return spawnCli(process.execPath, [bin, ...args], { encoding: 'utf8' });
}

describe('CLI validation and receipt reporting', () => {
  let temp: string;
  let deal: string;
  let receipt: string;
  beforeEach(() => {
    temp = mkdtempSync(resolve(tmpdir(), 'uwmd-reporting-'));
    deal = resolve(temp, 'deal.uwx.md');
    receipt = resolve(temp, 'deal.receipt.json');
    writeFileSync(deal, partial);
  });
  afterEach(() => rmSync(temp, { recursive: true, force: true }));

  function issue() {
    return cli('receipt', 'issue', deal, '--output', receipt, '--issued-at', issuedAt);
  }

  it('assesses a screening record independently of later stage gaps', async () => {
    const file = resolve(root, 'conformance/documents/fixtures/01-minimal-screening.uwx.md');
    const result = await cli('assess', file, '--stage', 'term_sheet', '--json');
    expect(result.status, result.stderr).toBe(0);
    expect(JSON.parse(result.stdout)).toMatchObject({
      valid: true, ready: false, stage: 'term_sheet', readiness: { scope: true, screening: true, term_sheet: false },
    });
  });

  it('passes check requests and intake units to assessment without rewriting the record', async () => {
    const file = resolve(root, 'conformance/documents/fixtures/01-minimal-screening.uwx.md');
    const requests = resolve(temp, 'requests.json');
    writeFileSync(requests, '[{"check":"coverage","mode":"compute","period":"Y1"},{"check":"custom","path":""}]');
    const result = await cli('assess', file, '--requests', requests, '--json');
    expect(JSON.parse(result.stdout).checks).toContainEqual(expect.objectContaining({
      check: 'coverage', period: 'Y1', state: 'unverifiable',
    }));
    expect(JSON.parse(result.stdout).checks).toContainEqual(expect.objectContaining({ path: '' }));
    const intake = resolve(temp, 'intake.json');
    const path = '/sections/rent_roll/content/units/0/base_rent_annual';
    writeFileSync(intake, JSON.stringify([{ path, unit: 'USD/month' }]));
    const declared = resolve(temp, 'currency.uwx.md');
    writeFileSync(declared, readFileSync(file, 'utf8').replace('flags: []', 'currency_code: USD\nflags: []'));
    const invalid = await cli('assess', declared, '--intake', intake, '--json');
    expect(invalid.status).toBe(1);
    expect(JSON.parse(invalid.stdout)).toMatchObject({
      valid: false, ready: null, checks: [], diagnostics: expect.arrayContaining([expect.objectContaining({ path, code: 'UNIT-01' })]),
    });
  });

  it('keeps clean validation separate from incomplete optional later stages and skipped checks', async () => {
    const minimal = readFileSync(resolve(root, 'conformance/documents/fixtures/01-minimal-screening.uwx.md'), 'utf8');
    const clean = minimal; // Re-authored nested metadata is already complete.
    const file = resolve(temp, 'clean.uwx.md');
    writeFileSync(file, clean);
    const human = await cli('validate', file);
    const json = await cli('validate', file, '--json');
    expect(human.status).toBe(0);
    expect(json.status).toBe(0);
    expect(JSON.parse(json.stdout)).toMatchObject({
      overall_status: 'clean', stage_readiness: { scope: true, screening: true, full_underwrite: false },
    });
    expect(human.stdout).toContain('Validation result: CLEAN');
    expect(human.stdout).toContain('Stage Readiness (workflow completeness):');
    expect(human.stdout).toContain('screening: complete');
    expect(human.stdout).toContain('full_underwrite: incomplete');
    expect(human.stdout).not.toContain('✗');
    expect(human.stdout).toMatch(/Cross-checks: \d+ evaluated, [1-9]\d* skipped/);
    expect(human.stdout).toContain('Skipped cross-checks were not evaluated');
    expect(human.stdout).toContain('Receipt readiness: not checked.');
    expect(human.stdout).toContain('Receipt/hash verification: not checked.');
  });

  it('does not imply Lite syntax validation evaluates workflow or receipt metrics', async () => {
    const result = await cli('validate', resolve(root, 'conformance/lite/fixtures/01-minimal.uw.md'));
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Validation result: CLEAN');
    expect(result.stdout).toContain('not checked for Lite syntax validation');
    expect(result.stdout).toContain('Cross-checks: not checked');
    expect(result.stdout).toContain('Receipt readiness: not checked.');
  });

  it('issues a complete receipt with one explicitly uncomputed metric', async () => {
    expect(partial).not.toBe(fixture);
    const result = await issue();
    expect(result.status).toBe(0);
    const payload = JSON.parse(readFileSync(receipt, 'utf8'));
    expect(payload.issued_at).toBe(issuedAt);
    expect(payload.computation.results).toHaveLength(10);
    expect(payload.computation.results.filter((r: { computed: boolean }) => !r.computed)).toEqual([
      { calc_id: 'cash_on_cash', computed: false, value: null, unit: '%' },
    ]);
    expect(result.stdout.replace(/sha256:[0-9a-f]{64}/g, '<digest>')).toMatchInlineSnapshot(`
"Receipt issued for deal.uwx.md → deal.receipt.json (org.uwmd.pack.multifamily@1.0.2)
Metric completeness: partial
Computed: 9/10
Uncomputed: cash_on_cash
Uncomputed metrics evaluated to no value, typically because their structured inputs are absent. The receipt records both computed and uncomputed result statuses.
Missing inputs are a completeness gap; they do not indicate a receipt/hash verification failure.
Canonicalization: uw-envelope-semantic@3.0
Document hash: <digest>
Results hash: <digest>
Receipt/hash verification: not checked against a prior receipt.
A receipt attests that these outputs follow from this record. It does not attest that the inputs are true.
"
`);
  });

  it('reports complete metric coverage when all structured inputs exist', async () => {
    writeFileSync(deal, covered);
    const result = await issue();
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Metric completeness: complete\nComputed: 10/10\nUncomputed: none');
  });

  it('keeps --stdout machine readable without adding presentation fields', async () => {
    const result = await cli('receipt', 'issue', deal, '--stdout', '--issued-at', issuedAt);
    expect(result.status).toBe(0);
    expect(result.stderr).toBe('');
    const payload = JSON.parse(result.stdout);
    expect(payload.computation.results).toHaveLength(10);
    expect(payload).not.toHaveProperty('metric_completeness');
    expect(existsSync(receipt)).toBe(false);
  });

  it('refuses an unregistered class without substituting a pack', async () => {
    writeFileSync(deal, fixture.replace('asset_class: multifamily', 'asset_class: __unregistered_test_class__'));
    const result = await issue();
    expect(result.status).toBe(1);
    expect(result.stdout).toBe('');
    expect(result.stderr).toContain('Receipt refused [RCP_PACK_UNRESOLVED]');
    expect(result.stderr).not.toContain('[RCP_PACK_UNRESOLVED]: [RCP_PACK_UNRESOLVED]');
    expect(result.stderr).toContain('__unregistered_test_class__');
    expect(result.stderr).toContain('No receipt was issued. Receipt/hash verification was not performed.');
    expect(existsSync(receipt)).toBe(false);
  });

  it('names the unresolved calculation, section and variants in a calc refusal', async () => {
    // Two debt_structure variants and no selectable one. Pack 1.0.1's
    // cash_on_cash returns null without stated equity, so add the fixture's
    // sources_uses to reach its debt_structure read.
    const variants = readFileSync(resolve(root, 'conformance/calc/fixtures/variant-03-unresolvable/deal.uwx.md'), 'utf8');
    const sourcesUses = fixture.match(/```json uw:section=sources_uses[^\n]*\r?\n[\s\S]*?```/)?.[0];
    expect(sourcesUses).toBeDefined();
    const file = resolve(temp, 'unresolvable.uwx.md');
    writeFileSync(file, `${variants.trimEnd()}\n\n${sourcesUses}\n`);
    const result = await cli('receipt', 'issue', file, '--output', receipt, '--issued-at', issuedAt);
    expect(result.status).toBe(1);
    expect(result.stderr).toContain('Receipt refused [RCP_COMPUTATION_FAILED]: Refusing to issue');
    expect(result.stderr).toContain('cash_on_cash (CALC-RESOLVE-002)');
    expect(result.stderr).toContain('Cannot select debt_structure');
    expect(result.stderr).toContain('producer-senior');
    expect(result.stderr).toContain('producer-mezz');
    expect(existsSync(receipt)).toBe(false);
  });

  it('verifies matching uncomputed statuses without treating missing equity as failure', async () => {
    expect((await issue()).status).toBe(0);
    const result = await cli('receipt', 'verify', deal, receipt);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('Receipt verification verdict: VERIFIED');
    expect(result.stdout).not.toContain('[RCP-');
    const json = await cli('receipt', 'verify', deal, receipt, '--json');
    expect(JSON.parse(json.stdout)).toMatchObject({ verdict: 'verified', issues: [] });
  });

  it('reports a document hash mismatch independently of partial metric coverage', async () => {
    expect((await issue()).status).toBe(0);
    writeFileSync(deal, partial.replace('"total_units": 160', '"total_units": 161'));
    const result = await cli('receipt', 'verify', deal, receipt);
    expect(result.status).toBe(1);
    expect(result.stdout).toContain('Receipt verification verdict: FAILED');
    expect(result.stdout).toContain('[RCP-01]');
    expect(result.stdout).toContain('expected sha256:');
    expect(result.stdout).toContain('got sha256:');
    expect(result.stdout).toContain('An uncomputed metric alone is a completeness gap');
    const json = await cli('receipt', 'verify', deal, receipt, '--json');
    expect(json.status).toBe(1);
    expect(JSON.parse(json.stdout)).toMatchObject({ verdict: 'failed', issues: [expect.objectContaining({ code: 'RCP-01' })] });
  });
});
