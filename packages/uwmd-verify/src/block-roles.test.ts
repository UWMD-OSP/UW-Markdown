import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { resolveRoleBlock } from './block-roles.js';
import { BLOCK_ROLES, CROSS_CHECK_ROLE_PREFERENCE } from './protocol.js';
import { parseUWFile, getSection } from './parser.js';
import { validateUWFile } from './validator.js';
import { computeBlockHash } from './integrity.js';
import { stringifyUWX } from './lite-bridge.js';
import { toUWEnvelope, fromUWEnvelope } from './envelope.js';
import { stringifyUWJson, parseUWJson } from './uwjson.js';
import { stringifyUWXml, parseUWXml } from './uwxml.js';
import { encodeUWCSVBundle, decodeUWCSVBundle } from './uwcsv.js';
import type { ParsedUWFile, UWBlock } from './types.js';

const meta = (section: string) => ({ section, lifecycle: { revision: 1, superseded: false }, provenance: { source: 'manual', agent_id: null, agent_version: null, actor: 'host', timestamp: '2026-09-11T00:00:00Z', notes: null }, quality: { confidence: 'high' as const, human_review_required: false, flags: [] }, integrity: { input_hash: null } });
function block(content: Record<string, unknown>, section = 'debt_structure', variant?: string): UWBlock {
  return { annotation: { section, ...(variant ? { variant } : {}) }, content, meta: meta(section),
    prose: '', rawJson: JSON.stringify(content), lineStart: 1, lineEnd: 1 };
}
function file(sections: Record<string, UWBlock | Record<string, UWBlock>>): ParsedUWFile {
  return { frontmatter: { uw_version: '3.0', asset_class: 'multifamily' } as ParsedUWFile['frontmatter'], sections,
    prose: {}, pipeline_log: [], custom_calculations: [], custom_scenarios: [], extensions: {}, superseded: {}, raw: '' };
}
const frontmatter = "---\nuw_version: \"3.0\"\ndeal_id: roles\ndeal_name: Synthetic roles\nasset_class: multifamily\nlast_modified: \"2026-09-11T00:00:00Z\"\n---\n";
const document = (role: unknown = 'primary') => `${frontmatter}Untouched prose.

\`\`\`json uw:section=property source=manual v=1
${JSON.stringify({ _meta: meta('property'), _role: role, total_units: 100 }, null, 2)}
\`\`\`

Untouched tail.
`;

describe('RFC 0040 role selection', () => {
  it('publishes frozen role vocabulary and preferences', () => {
    expect(Object.isFrozen(BLOCK_ROLES)).toBe(true);
    expect(Object.isFrozen(CROSS_CHECK_ROLE_PREFERENCE)).toBe(true);
    expect(Object.isFrozen(CROSS_CHECK_ROLE_PREFERENCE['CC-03'])).toBe(true);
  });
  it('registers exactly the format §5.3 preferences', () => {
    // A surface test: a rule gaining or losing a preference is a §5.3 change.
    const hedgeRules = ['HDG-01', 'HDG-02', 'HDG-03', 'HDG-06', 'HDG-07', 'HDG-08',
      'HDG-09', 'HDG-10', 'ESC-04'];
    expect(CROSS_CHECK_ROLE_PREFERENCE).toEqual({
      'CC-01': { rent_roll: 'detail' },
      ...Object.fromEntries(['CC-02', 'CC-03', 'CC-05', 'CC-09', ...hedgeRules]
        .map((code) => [code, { debt_structure: 'senior' }])),
    });
    for (const code of hedgeRules) expect(Object.isFrozen(CROSS_CHECK_ROLE_PREFERENCE[code])).toBe(true);
  });
  it('selects senior before primary/default and exposes evidence', () => {
    const senior = block({ _role: 'senior' });
    expect(resolveRoleBlock({ producer: senior, default: block({ _role: 'primary' }) }, 'debt_structure', [], 'CC-03'))
      .toMatchObject({ block: senior, evidence: { variant: 'producer', via: 'role' } });
  });
  it('selects an explicit key before consulting a duplicate role', () => {
    const map = { t12: block({}), a: block({ _role: 'primary' }), b: block({ _role: 'primary' }) };
    expect(resolveRoleBlock(map, 'operating_statement', ['t12'])).toMatchObject({ variant: 't12', evidence: { via: 'preference' } });
    expect(resolveRoleBlock(map, 'operating_statement')).toMatchObject({ state: 'unresolvable', detail: 'multiple variants claim role primary: a, b' });
  });
  it('refuses consulted duplicate seniors even with a default', () => {
    const result = resolveRoleBlock({ a: block({ _role: 'senior' }), b: block({ _role: 'senior' }), default: block({}) }, 'debt_structure', [], 'CC-03');
    expect(result).toMatchObject({ state: 'unresolvable', detail: 'multiple variants claim role senior: a, b' });
  });
  it.each(['preferred', 'default', 'base', 'sole', 'single'])('excludes components on the %s path', (path) => {
    const component = block({ _role: 'component' });
    const entry = path === 'single' ? component : { [path]: component };
    expect(resolveRoleBlock(entry, 'debt_structure', ['preferred'], 'CC-03')).toMatchObject({ state: 'unresolvable' });
  });
  it('allows repeated components, filters before the sole fallback', () => {
    expect(resolveRoleBlock({ a: block({ _role: 'component' }), b: block({ _role: 'component' }), c: block({}) }, 'noi_model'))
      .toMatchObject({ variant: 'c', evidence: { via: 'sole' } });
  });
  it.each(['main', null, ['primary'], 1, {}].map(role => ({ role })))('rejects invalid role $role even in an unselected variant', ({ role }) => {
    const result = validateUWFile(file({ sources_uses: { default: block({ total_sources: 1, total_uses: 1 }, 'sources_uses'), bad: block({ _role: role }, 'sources_uses', 'bad') } }));
    expect(result.issues.find(i => i.code === 'ROLE-01')).toMatchObject({ severity: 'error', field: '_role' });
    expect(result.coverage['CC-04']?.status).toBe('evaluated');
    expect(resolveRoleBlock({ default: block({ _role: role }) }, 'sources_uses')).toMatchObject({ state: 'unresolvable' });
  });
  it('records detail and primary selections separately for CC-01', () => {
    const result = validateUWFile(file({ rent_roll: {
      summary: block({ _role: 'summary', gross_potential_rent: 999 }, 'rent_roll'),
      detail: block({ _role: 'detail', gross_potential_rent: 100 }, 'rent_roll'),
    }, operating_statement: {
      producer: block({ _role: 'primary', gross_potential_rent: 100 }, 'operating_statement'),
      other: block({ gross_potential_rent: 999 }, 'operating_statement'),
    } }));
    expect(result.coverage['CC-01']).toEqual({ status: 'evaluated', resolutions: {
      rent_roll: { variant: 'detail', via: 'role' }, operating_statement: { variant: 'producer', via: 'primary' },
    } });
    expect(result.issues.some(i => i.code === 'CC-01')).toBe(false);
  });
  it('restores all four senior debt checks including direct CC-03', () => {
    const parsed = file({
      debt_structure: { senior: block({ _role: 'senior', loan_amount: 600, ltv_basis: 'underwritten-value', ltv: 0.6, annual_debt_service: 50, underwritten_noi: 100, dscr: 2 }), junior: block({ _role: 'junior', loan_amount: 999 }) },
      sources_uses: block({ sources: { loan_amount: 600 } }, 'sources_uses'),
      valuation: block({ underwritten_value: 1000 }, 'valuation'),
      stress_tests: block({ base_case: { annual_debt_service: 50 } }, 'stress_tests'),
    });
    parsed.frontmatter.conventions = { reserves_placement: 'below-noi' };
    parsed.sections.noi_model = parseUWFile(`${frontmatter}\n\`\`\`json uw:section=noi_model source=manual\n{"income":{"effective_gross_income":100},"expenses":{"operating_ex_reserves":0}}\n\`\`\`\n`).sections.noi_model!;
    const result = validateUWFile(parsed);
    for (const code of ['CC-02', 'CC-03', 'CC-05', 'CC-09']) {
      expect(result.coverage[code]?.status, code).toBe('evaluated');
    }
    for (const code of ['CC-02', 'CC-05', 'CC-09']) {
      expect(result.coverage[code]?.resolutions?.['debt_structure']).toEqual({ variant: 'senior', via: 'role' });
    }
    // CC-03 selects one senior per point (RFC 0098 D7); a block stating no point
    // is outstanding at both.
    expect(result.coverage['CC-03']?.resolutions).toMatchObject({
      'debt_structure@closing': { variant: 'senior', via: 'role' },
      'debt_structure@stabilization': { variant: 'senior', via: 'role' },
    });
  });
  it('uses the declared property NOI in CC-12', () => {
    const parsed = file({ components: block({ retail: { component_class: 'retail', net_operating_income: 40 }, office: { component_class: 'office', net_operating_income: 60 } }, 'components'),
      noi_model: { property: block({ _role: 'primary', net_operating_income: 100 }, 'noi_model'), unit: block({ _role: 'component', net_operating_income: 40 }, 'noi_model') } });
    parsed.frontmatter.asset_class = 'mixed_use';
    const result = validateUWFile(parsed);
    expect(result.coverage['CC-12']).toMatchObject({ status: 'evaluated', resolutions: { noi_model: { variant: 'property', via: 'primary' } } });
    expect(result.issues.some(i => i.code === 'CC-12')).toBe(false);
  });
  it('keeps the legacy role-free shape and does not alias _meta.role', () => {
    const plain = block({ _meta: meta('sources_uses'), total_sources: 100, total_uses: 100 }, 'sources_uses');
    const baseline = validateUWFile(file({ sources_uses: plain }));
    const ignored = { ...plain, content: { ...plain.content, _meta: { ...plain.meta, role: 'component' } } };
    expect(validateUWFile(file({ sources_uses: ignored }))).toEqual(baseline);
    expect(baseline.coverage['CC-04']).toEqual({ status: 'evaluated' });
  });
});

// The trusted writers (editor and agent runner) are starter products; their
// role cases live in @uwmd/core's editor.block-roles.test.ts (RFC 0083).
describe('RFC 0040 representations and integrity', () => {
  it('preserves the annotation through Markdown, JSON, XML and CSV envelopes', async () => {
    const parsed = parseUWFile(document()); const envelope = toUWEnvelope(parsed);
    expect(getSection(parseUWFile(stringifyUWX(envelope)), 'property')?.content['_role']).toBe('primary');
    const representations = [parseUWJson(stringifyUWJson(parsed)), await parseUWXml(await stringifyUWXml(envelope)), await decodeUWCSVBundle(await encodeUWCSVBundle(envelope))];
    for (const decoded of representations) {
      expect(getSection(fromUWEnvelope(decoded), 'property')?.content['_role']).toBe('primary');
    }
  });
  it('covers _role under the block hash (Protocol §V.9)', async () => {
    const original = block({ _role: 'senior', loan_amount: 100 });
    const changed = { ...original, content: { ...original.content, _role: 'junior' } };
    expect(await computeBlockHash(changed)).not.toBe(await computeBlockHash(original));
  });
});

describe('RFC 0040 Markdown variant routing', () => {
  const fence = (variant: string, content: Record<string, unknown>) => `\n\`\`\`json uw:section=debt_structure variant=${variant} source=manual v=1\n${JSON.stringify({ _meta: meta('debt_structure'), ...content })}\n\`\`\`\n`;
  it.each([false, true])('keeps unannotated peers when the role appears first=%s', (first) => {
    const parts = [fence('a', { _role: 'senior', loan_amount: 600 }), fence('b', { loan_amount: 100 }), fence('c', { _role: 'junior', loan_amount: 200 })];
    const parsed = parseUWFile(frontmatter + (first ? parts : [...parts].reverse()).join(''));
    expect(Object.keys(parsed.sections['debt_structure']!).sort()).toEqual(['a', 'b', 'c']);
    expect(resolveRoleBlock(parsed.sections['debt_structure'], 'debt_structure', [], 'CC-03')).toMatchObject({ variant: 'a' });
  });
});

describe('RFC 0040 conformance fixture coverage', () => {
  const fixture = (name: string) => validateUWFile(parseUWFile(readFileSync(resolve(process.cwd(), '../..', 'conformance/documents/fixtures', `${name}.uwx.md`), 'utf8')));
  it('evaluates the producer-keyed statements in the real Markdown fixture', () => {
    const result = fixture('10-declared-roles');
    for (const code of ['CC-01', 'CC-03', 'CC-09']) expect(result.coverage[code]?.status, code).toBe('evaluated');
    // A stated subtotal is not reconstruction evidence (RFC 0138).
    expect(result.coverage['CC-05']).toMatchObject({ status: 'skipped', reason: 'field_absent' });
    const source = readFileSync(resolve(process.cwd(), '../..', 'conformance/documents/fixtures/10-declared-roles.uwx.md'), 'utf8');
    const complete = source.replace('flags: []', 'conventions:\n  reserves_placement: below-noi\nflags: []')
      .replace('"net_operating_income": 600000', '"income":{"effective_gross_income":650000},"expenses":{"operating_ex_reserves":50000},"net_operating_income":600000');
    expect(validateUWFile(parseUWFile(complete)).coverage['CC-05']?.status).toBe('evaluated');
    expect(result.issues.filter(issue => issue.code === 'CC-16')).toEqual([]);
  });
  it('reports a consulted senior collision once, with the affected rules', () => {
    const result = fixture('11-role-collision');
    const issues = result.issues.filter(issue => issue.code === 'CC-16');
    expect(issues).toHaveLength(1);
    expect(issues[0]?.message).toContain('multiple variants claim role senior: a, b');
    expect(issues[0]?.message).toContain('CC-02, CC-03, CC-05, CC-09');
    for (const code of ['CC-02', 'CC-03', 'CC-05', 'CC-09']) expect(result.coverage[code]?.reason, code).toBe('variant_unresolvable');
  });
  it('refuses invalid or component-only statements without claiming no default exists', () => {
    const result = fixture('12-role-eligibility');
    expect(result.issues.some(issue => issue.code === 'ROLE-01')).toBe(true);
    expect(result.coverage['CC-03']?.reason).toBe('variant_unresolvable');
    expect(result.issues.filter(issue => issue.code === 'CC-16').every(issue => !issue.message.includes('none is named default'))).toBe(true);
  });
});

it('preserves CC-15 scenario exemption even if the property NOI has a role collision', () => {
  const result = validateUWFile(file({
    lease_up_schedule: {
      downside: block({ stabilized_summary: { annualized_noi: 100 } }, 'lease_up_schedule', 'downside'),
      upside: block({ stabilized_summary: { annualized_noi: 200 } }, 'lease_up_schedule', 'upside'),
    },
    noi_model: { a: block({ _role: 'primary' }, 'noi_model'), b: block({ _role: 'primary' }, 'noi_model') },
  }));
  expect(result.coverage['CC-15']).toEqual({ status: 'skipped', reason: 'not_applicable', detail: 'no base variant' });
  expect(result.issues.filter(issue => issue.code === 'CC-16').some(issue => issue.message.includes('CC-15'))).toBe(false);
});

it('names both mixed-use checks when the components statement cannot resolve', () => {
  const result = validateUWFile(file({ components: block({ _role: 'component' }, 'components') }));
  expect(result.issues.find(issue => issue.code === 'CC-16')?.message).toContain('CC-11, CC-12');
});

describe('declared role preference (RFC 0066)', () => {
  const map = {
    a: block({ _role: 'senior', loan_amount: 6 }, 'debt_structure', 'a'),
    b: block({ _role: 'junior', loan_amount: 1 }, 'debt_structure', 'b'),
  };
  it("uses a calculation's declared role in place of a check's registered one", () => {
    expect(resolveRoleBlock(map, 'debt_structure', [], 'CC-02', 'junior')).toMatchObject({ state: 'resolved', variant: 'b' });
    expect(resolveRoleBlock(map, 'debt_structure', [], 'CC-02')).toMatchObject({ state: 'resolved', variant: 'a' });
    expect(resolveRoleBlock(map, 'debt_structure')).toMatchObject({ state: 'unresolvable' });
  });
});
