import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ConnectorError, explainCode, MAX_SOURCE_BYTES, validateSource, verifySource } from './tools.js';
import { CONNECTOR_VERSION } from './version.js';

const repo = (path: string) => readFileSync(resolve(__dirname, '../../..', path), 'utf8');
const VALID = repo('examples/verification/deal.uwx.md');
const WRONG_CAP_RATE = repo('examples/verification/deal.wrong-cap-rate.uwx.md');

describe('validateSource', () => {
  it('validates a clean record', () => {
    const result = validateSource(VALID);
    expect(result.valid).toBe(true);
    expect(typeof result.readiness?.screening).toBe('boolean');
    for (const issue of result.diagnostics) {
      expect(issue).toMatchObject({ code: expect.any(String), path: expect.any(String), severity: expect.any(String) });
      expect(issue).not.toHaveProperty('field');
    }
  });

  it('reports a parse refusal as a ConnectorError carrying the standard code', () => {
    expect(() => validateSource('---\nuw_version: "9.9"\n---\n')).toThrow(expect.objectContaining({ code: 'UNSUPPORTED_FORMAT_VERSION' }));
  });

  it('refuses no source and an oversized source', () => {
    expect(() => validateSource('')).toThrow(ConnectorError);
    expect(() => validateSource(undefined)).toThrow(expect.objectContaining({ code: 'UWMD-MCP-NO-SOURCE' }));
    expect(() => validateSource('x'.repeat(MAX_SOURCE_BYTES + 1))).toThrow(expect.objectContaining({ code: 'UWMD-MCP-TOO-LARGE' }));
  });
});

describe('verifySource', () => {
  it('verifies a record whose stated metrics all recompute', async () => {
    const result = await verifySource(VALID);
    expect(result.assessment).toEqual(validateSource(VALID));
    expect(result.assessment).toMatchObject({ valid: true, arithmetic: 'verified' });
    expect(result.integrity.ok).toBe(true);
    expect(result.provenance.ok).toBe(true);
    expect(result).not.toHaveProperty('ok');
  });

  it('keeps split coverage checks distinct and rejects retired quick IDs', async () => {
    const period = { start: '2028-01-01', end_exclusive: '2029-01-01', point_in_time: 'closing' };
    const model = { coverage_period: period, net_operating_income: 1400000, net_cash_flow: 1350000 };
    const loan = {
      coverage_period: period, loan_amount: 10000000, annual_debt_service: 1000000,
      amortizing_sizing_annual_debt_service: 1200000,
      sizing_metrics: { dscr_ncf: [
        { value: 1.35, dscr_debt_service: 'actual' },
        { value: 1.35, dscr_debt_service: 'amortizing-constant' },
      ] },
    };
    const source = [
      '---', 'uw_version: "3.0"', 'asset_class: office', 'currency_code: USD',
      'conventions:', '  reserves_placement: below-noi', 'quick_metrics:',
      '  dscr_noi: 1.40', '  dscr_noi_dscr_debt_service: actual',
      '  debt_yield_noi: 0.14', '  debt_yield_noi_balance: loan-at-close', '---', '',
      '```json uw:section=noi_model', JSON.stringify(model), '```', '',
      '```json uw:section=debt_structure', JSON.stringify(loan), '```', '',
    ].join('\n');
    const { assessment } = await verifySource(source);
    const sizing = '/sections/debt_structure/content/sizing_metrics/dscr_ncf';
    expect(assessment.checks).toEqual(expect.arrayContaining([
      expect.objectContaining({ path: '/frontmatter/quick_metrics/dscr_noi', state: 'verified' }),
      expect.objectContaining({ path: '/frontmatter/quick_metrics/debt_yield_noi', state: 'verified' }),
      expect.objectContaining({ path: `${sizing}/0/value`, state: 'verified' }),
      expect.objectContaining({ path: `${sizing}/1/value`, state: 'failed' }),
    ]));
    const retired = validateSource(source.replace('quick_metrics:', 'quick_metrics:\n  dscr: 1.40'));
    expect(retired.diagnostics).toContainEqual(expect.objectContaining({ code: 'CHK-03' }));
  });

  it('fails the record with a wrong stated cap rate, naming what was stated and recomputed', async () => {
    const result = await verifySource(WRONG_CAP_RATE);
    expect(result.assessment).toMatchObject({ valid: true, arithmetic: 'failed' });
    expect(result.assessment.checks).toContainEqual(expect.objectContaining({
      path: '/frontmatter/quick_metrics/cap_rate', state: 'failed',
      diagnostics: expect.arrayContaining([expect.objectContaining({
        code: 'CHK-01', params: expect.objectContaining({ actual: '0.0600', expected: '0.0542' }),
      })]),
    }));
  });
});

describe('explainCode', () => {
  it.each(['CS-02b', 'invalid_claim_member', 'unsupported_registry'])('resolves %s literally', code => {
    expect(explainCode(code).code).toBe(code);
  });
  it('requires the registered spelling', () => {
    expect(() => explainCode('size-01')).toThrow(expect.objectContaining({ code: 'UWMD-MCP-UNKNOWN-CODE' }));
    const entry = explainCode('SIZE-01');
    expect(entry.code).toBe('SIZE-01');
    expect(entry.severity).toBe('error');
    expect(entry.remediation?.length).toBeGreaterThan(0);
  });

  it('explains a blocked check without reading its message', () => {
    expect(explainCode('REQ-02')).toMatchObject({ code: 'REQ-02', reason: 'missing_input', action: 'request_input' });
  });

  it('refuses an unknown or missing code', () => {
    expect(() => explainCode('NOPE-99')).toThrow(expect.objectContaining({ code: 'UWMD-MCP-UNKNOWN-CODE' }));
    expect(() => explainCode('')).toThrow(expect.objectContaining({ code: 'UWMD-MCP-NO-CODE' }));
  });
});

describe('version', () => {
  it('matches package.json and server.json', () => {
    const pkg = JSON.parse(readFileSync(resolve(__dirname, '../package.json'), 'utf8')) as { version: string };
    const server = JSON.parse(readFileSync(resolve(__dirname, '../server.json'), 'utf8')) as { version: string; packages: Array<{ version: string }> };
    expect(CONNECTOR_VERSION).toBe(pkg.version);
    expect(server.version).toBe(pkg.version);
    expect(server.packages.map((p) => p.version)).toEqual([pkg.version]);
  });
});

// The declared MCP registry schema caps this field at100 characters.
it('keeps the staged registry description within its upstream schema limit', () => {
  const manifest = JSON.parse(repo('packages/uwmd-mcp/server.json')) as { description: string };
  expect(manifest.description.length).toBeGreaterThan(0);
  expect(manifest.description.length).toBeLessThanOrEqual(100);
});


describe('document-facts profile binding boundary', () => {
  it.each(['loan-quote-v1', 'offering-memorandum-v1', 'appraisal-abstract-v1'])('refuses %s before record validation or verification', async profile => {
    const source = `---\nuw_version: "3.0"\ndocument_profile: ${profile}\n---\n`;
    expect(() => validateSource(source)).toThrow(expect.objectContaining({ code: 'UWMD-MCP-DOCUMENT-PROFILE-UNSUPPORTED' }));
    await expect(verifySource(source)).rejects.toMatchObject({ code: 'UWMD-MCP-DOCUMENT-PROFILE-UNSUPPORTED' });
  });
});
