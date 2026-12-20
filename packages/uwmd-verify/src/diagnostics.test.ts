import { readFileSync, readdirSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { expect, it } from 'vitest';
import { diagnostic, diagnosticEntries, lookupDiagnostic } from './diagnostics.js';
import { BUILTIN_REMEDIATIONS, VALIDATOR_CODE_FAMILIES, validatorCodeFamily } from './protocol.js';

it('routes exact pairs independently of prose and refuses unknown emissions', () => {
  expect(diagnostic('CHK-02', '', { conflicting_path: '/a~1b/~0' })).toEqual({
    code: 'CHK-02', path: '', params: { conflicting_path: '/a~1b/~0' },
    capability: 'arithmetic', domain: 'arithmetic', severity: 'error',
    reason: 'scope_conflict', action: 'review_conflict',
  });
  expect(lookupDiagnostic('CHK-02', 'identity')?.domain).toBe('structural');
  expect(lookupDiagnostic('NUM-02', 'validate')?.domain).toBe('structural');
  expect(lookupDiagnostic('NUM-02')?.domain).toBe('arithmetic');
  expect(lookupDiagnostic('CHK-02', 'parse')).toBeUndefined();
  expect(lookupDiagnostic('CC-999')).toBeUndefined();
  expect(() => diagnostic('CC-999', '')).toThrow();
  expect(() => diagnostic('CLS-01', '')).toThrow();
  expect(diagnostic('DQ-04', '', { stage: 'screening' }, undefined, 'Voir').message).toBe('Voir');
});

it('publishes exactly the runtime entries with unique capability/code pairs and closed JSON Schemas', () => {
  const registry = JSON.parse(readFileSync(new URL('../../../spec/diagnostics/registry.json', import.meta.url), 'utf8'));
  expect(registry).toEqual({ registry_version: '1.0', entries: diagnosticEntries });
  const ajv = new Ajv2020();
  const keys = new Set<string>();
  for (const entry of diagnosticEntries) {
    const { code, capability, params_schema } = entry;
    const key = `${capability}:${code}`;
    expect(keys.has(key), key).toBe(false);
    keys.add(key);
    expect(lookupDiagnostic(code, capability)).toEqual(entry);
    expect(params_schema).toMatchObject({ type: 'object', additionalProperties: false });
    expect(ajv.compile(params_schema)({ unknown: 1 }), key).toBe(false);
  }
});

it('covers legacy rules and every literal diagnostic, including helper-routed codes', () => {
  for (const { code, severity } of BUILTIN_REMEDIATIONS) {
    expect(lookupDiagnostic(code)?.severity, code).toBe(severity);
    for (const owner of validatorCodeFamily(code)?.capabilities ?? []) {
      // Protocol §III.6a assigns only RSV-06 through RSV-08 to balance verification.
      if (owner === 'verify-reserve-accounts' && /^RSV-0[1-5]$/.test(code)) continue;
      expect(lookupDiagnostic(code, owner)?.severity, `${owner}/${code}`).toBe(severity);
    }
  }
  for (const name of ['SECTION', 'VERSION', 'SOURCE', 'TIMESTAMP', 'CONFIDENCE']) {
    expect(lookupDiagnostic(`META_FIELD_MISSING_${name}`)?.severity).toBe('warning');
  }
  const missing = new Set<string>();
  const scan = (file: string, directory: URL) => {
    const source = readFileSync(new URL(file, directory), 'utf8');
    // Include literals routed through helpers, plus codes without a family
    // separator passed directly to diagnostic() or pro-forma findings.
    const literals = /['"]([A-Z][A-Z0-9]*[-_][A-Z0-9_-]+[a-z]?)['"]/g;
    const direct = /(?:\b(?:diagnostic|addFinding)\(\s*|\bcode:\s*)['"]([a-zA-Z0-9_-]+)['"]/g;
    for (const [, code] of [...source.matchAll(literals), ...source.matchAll(direct)]) {
      if (['SHA-256', 'YYYY-MM', 'YYYY-Qn', 'UWMD_SPEC_DIR', 'META_FIELD_MISSING_'].includes(code)) continue;
      if (file === 'protocol.ts' && (code === 'CC-MOD-01' || VALIDATOR_CODE_FAMILIES.some(f => f.prefix === code))) continue;
      const entry = lookupDiagnostic(code);
      if (!entry || entry.retired_in) missing.add(`${file} ${code}`);
    }
  };
  const src = new URL('./', import.meta.url);
  for (const file of readdirSync(src, { recursive: true, encoding: 'utf8' })) {
    if (file.endsWith('.ts') && !file.endsWith('.test.ts') && file !== 'diagnostics.ts') scan(file, src);
  }
  const python = new URL('../../../implementations/python/', import.meta.url);
  for (const file of readdirSync(python)) if (/^uwmd.*[.]py$/.test(file)) scan(file, python);
  expect([...missing].sort()).toEqual([]);
});

it('checks typed parameters and pointers before emission', () => {
  const invalid: [string, Record<string, unknown>][] = [
    ['REQ-01', { allowed: [] }], ['REQ-02', {}], ['REQ-03', { expected_type: '' }],
    ['REQ-04', { candidate_paths: ['/bad~2'] }], ['REQ-05', { rule: [] }],
    ['REQ-06', { precision_source: 2 }], ['CHK-01', { expected: 1, actual: '1' }],
    ['CHK-02', { conflicting_path: 'property' }], ['CHK-03', { metric: '' }],
    ['UNIT-01', { actual_unit: 'USD' }], ['NUM-01', { denominator_path: '/~' }],
    ['NUM-02', { constraint: 'negative' }], ['NUM-03', { resource: 'scale', limit: 0 }],
    ['PATCH-01', { base: 'a', current: 'b', extra: true }], ['PATCH-02', { candidate_paths: [1] }],
    ['PATCH-03', { constraint: 'other' }], ['META-01', { row: {} }],
    ['DQ-06', { one_of: ['/sections/property'] }], ['DQ-06', { stage: 'anything' }], ['CC-01', { value: {} }],
  ];
  for (const [code, params] of invalid) expect(() => diagnostic(code, '', params), code).toThrow();
  expect(() => diagnostic('META-01', 'property.address')).toThrow();
  expect(diagnostic('PATCH-02', '', { candidate_paths: [] }).action).toBe('resolve_binding');
  expect(diagnostic('REQ-02', '/sections/debt_structure', { expected_type: 'array', unit: 'USD' }).severity).toBe('info');
});

it('pins the RFC 0136 parameter names, actions and meanings independently of both tables', () => {
  const cases: [string, string, string, Record<string, unknown>][] = [
    ['REQ-01', 'missing_convention', 'request_input', { allowed: ['per_payment'] }],
    ['REQ-02', 'missing_input', 'request_input', { expected_type: 'array' }],
    ['REQ-03', 'null_input', 'request_input', { expected_type: 'number' }],
    ['REQ-04', 'ambiguous_binding', 'resolve_binding', { candidate_paths: ['/a~1b'] }],
    ['REQ-05', 'unsupported_rule', 'install_rule', { rule: 'currency_code' }],
    ['REQ-06', 'missing_precision', 'recover_source', { precision_source: 'token' }],
    ['CHK-01', 'mismatch', 'review_conflict', { expected: '1.35', actual: '1.40' }],
    ['CHK-02', 'scope_conflict', 'review_conflict', { conflicting_path: '' }],
    ['CHK-03', 'retired_metric', 'review_conflict', { metric: 'old_metric' }],
    ['UNIT-01', 'wrong_unit', 'correct_unit', { expected_unit: 'USD/year', actual_unit: 'USD/month' }],
    ['NUM-01', 'zero_denominator', 'review_inputs', { denominator_path: '/debt' }],
    ['NUM-02', 'invalid_domain', 'review_inputs', { constraint: 'positive_denominator' }],
    ['NUM-03', 'resource_limit', 'review_inputs', { resource: 'intermediate_digits', limit: 4096 }],
    ['PATCH-01', 'stale_base', 'reload', { base: 'a', current: 'b' }],
    ['PATCH-02', 'ambiguous_target', 'resolve_binding', { candidate_paths: [] }],
    ['PATCH-03', 'unsafe_edit', 'review_edit', { constraint: 'overlap' }],
  ];
  const ajv = new Ajv2020();
  for (const [code, reason, action, params] of cases) {
    const { params_schema } = lookupDiagnostic(code)!;
    const validate = ajv.compile(params_schema);
    expect(validate(params), code).toBe(true);
    expect(diagnostic(code, '', params)).toMatchObject({ code, reason, action, params });
    expect(params_schema.required.slice().sort()).toEqual(Object.keys(params).sort());
    const optional = ['REQ-02', 'CHK-01'].includes(code) ? ['unit'] : [];
    expect(Object.keys(params_schema.properties).sort()).toEqual([...Object.keys(params), ...optional].sort());
    for (const key of Object.keys(params)) {
      const bad = { ...params, [key]: false };
      expect(validate(bad), code).toBe(false);
      expect(() => diagnostic(code, '', bad)).toThrow();
    }
  }
});

it('rejects malformed or mutable evidence that could change a published diagnostic', () => {
  const params = { candidate_paths: ['/a'] };
  const result = diagnostic('REQ-04', '', params);
  params.candidate_paths.push('malformed');
  expect(result.params).toEqual({ candidate_paths: ['/a'] });
  expect(() => diagnostic('META-01', '', new Date() as unknown as Record<string, unknown>)).toThrow();
  expect(() => diagnostic('CHK-01', '', { expected: 'ok', actual: 'no', unit: 'USD' })).toThrow();
  expect(() => diagnostic('REQ-04', '', { candidate_paths: [] })).toThrow();
  expect(() => diagnostic('NUM-03', '', { resource: 'scale', limit: 1.5 })).toThrow();
  expect(() => diagnostic('NUM-03', '', { resource: 'other', limit: 1 })).toThrow();
  expect(() => diagnostic('REQ-02', '', { expected_type: 'number', unit: undefined })).toThrow();
});
