// CC-14 / DQ-06 — section-level readiness (RFC 0028 / UW_FORMAT_SPEC §5.1,
// §5.3). CC-14 warns when a deal-record document has no property section at
// all, unconditionally on stage; DQ-06 names, at info severity, each section
// the declared deal_stage requires but the file lacks. One defect, one
// diagnostic: CC-14 suppresses both CC-13 (its precondition 4) and DQ-06's
// own property entry.

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BUILTIN_REMEDIATIONS,
  STAGE_REQUIREMENTS,
  STAGE_SECTION_OVERLAYS,
  requiredSectionsFor,
} from './protocol.js';
import { validateUWFile } from './validator.js';
import type { ParsedUWFile, UWBlock, ValidationMessage } from './types.js';

function block(section: string, content: Record<string, unknown>, annotation: Record<string, unknown> = {}): UWBlock {
  return {
    annotation: { section, ...annotation },
    content: { address: 'A', ...(section === 'borrower_sponsor' ? { principals: [{ name: 'A' }] } : {}), rentable_square_feet: 1, total_units: 1, critical_it_load_kw: 1, total_sites: 1, gross_acres: 1, stated: true, ...content },
    meta: { section, lifecycle: { revision: 1, superseded: false }, provenance: { source: 'manual', agent_id: null, agent_version: null, actor: 'test', timestamp: '2026-08-26T00:00:00Z', notes: null }, quality: { confidence: 'high', human_review_required: false, flags: [] }, integrity: { input_hash: null } },
    prose: '', rawJson: JSON.stringify(content), lineStart: 1, lineEnd: 1,
  };
}

function file(
  sections: Record<string, UWBlock>,
  frontmatterExtra: Record<string, unknown> = {},
): ParsedUWFile {
  return {
    frontmatter: { uw_version: '3.0', asset_class: 'office', ...frontmatterExtra } as ParsedUWFile['frontmatter'],
    sections, prose: {}, pipeline_log: [], custom_calculations: [], custom_scenarios: [],
    extensions: {}, superseded: {}, raw: '',
  };
}

const codes = (parsed: ParsedUWFile, code: string): ValidationMessage[] =>
  validateUWFile(parsed).issues.filter((i) => i.code === code);

describe('RFC 0116 stated sections and cumulative readiness', () => {
  it('does not count reserved values, empty containers, or all-null nested leaves', () => {
    const debt = block('debt_structure', {});
    debt.content = { _notes: 'narrative', _role: 'primary', nested: [{ value: null }, {}] };
    const parsed = file({
      property: block('property', {}), debt_structure: debt,
      borrower_sponsor: block('borrower_sponsor', {}), rent_roll: block('rent_roll', {}),
    }, { deal_stage: 'term_sheet' });
    expect(codes(parsed, 'DQ-06').map(i => i.section)).toEqual(['debt_structure']);
    expect(validateUWFile(parsed).stage_readiness.term_sheet).toBe(false);
    debt.content.nested = [{ value: false }];
    expect(validateUWFile(parsed).stage_readiness.term_sheet).toBe(true);
  });

  it('inherits a missing scope field through every later stage', () => {
    const sections = Object.fromEntries(STAGE_REQUIREMENTS.monitoring.required_sections.map(id => [id, block(id, {})]));
    sections.property!.content.address = null;
    expect(Object.values(validateUWFile(file(sections)).stage_readiness)).toEqual(Array(7).fill(false));
  });

  it('uses the class primary size or valuation, never an undefined property alias', () => {
    const property = block('property', {});
    property.content = { address: 'A', asset_class: 'office', units: 10, asking_price: 100 };
    const parsed = file({ property }, { deal_stage: 'scope' });
    expect(validateUWFile(parsed).stage_readiness.scope).toBe(false);
    parsed.sections.valuation = block('valuation', { purchase_price: 0 });
    expect(validateUWFile(parsed).stage_readiness.scope).toBe(true);
  });

  it.each([['data_center', 'dc_capacity'], ['manufactured_housing', 'mhc_sites']])(
    '%s needs %s from screening, without CLS-03', (asset_class, section) => {
      const parsed = file({ property: block('property', {}), debt_structure: block('debt_structure', {}), validation: block('validation', {}) }, { asset_class, deal_stage: 'screening' });
      expect(validateUWFile(parsed).stage_readiness.scope).toBe(true);
      expect(codes(parsed, 'DQ-06').map(i => i.section)).toEqual([section]);
      expect(codes(parsed, 'CLS-03')).toEqual([]);
    });
});

describe('validateUWFile — CC-14 property section missing (RFC 0028)', () => {
  it('warns when a deal record has no property section, and never blocks', () => {
    const parsed = file({});
    const found = codes(parsed, 'CC-14');
    expect(found).toHaveLength(1);
    expect(found[0]!.severity).toBe('warning');
    expect(found[0]!.section).toBe('property');
    const reg = BUILTIN_REMEDIATIONS.find((r) => r.code === 'CC-14');
    expect(reg).toBeDefined();
    expect(found[0]!.title).toBe(reg!.title);
    expect(found[0]!.remediation).toBe(reg!.remediation);
    expect(validateUWFile(parsed).overall_status).toBe('warnings');
  });

  it('fires at every stage — a scope-stage record without property warns too', () => {
    expect(codes(file({}, { deal_stage: 'scope' }), 'CC-14')).toHaveLength(1);
    expect(codes(file({}, { deal_stage: 'monitoring' }), 'CC-14')).toHaveLength(1);
  });

  it('is satisfied by a property section', () => {
    const parsed = file({ property: block('property', { address: '1 Main St' }) });
    expect(codes(parsed, 'CC-14')).toHaveLength(0);
  });

  it('an externalized property section is present, not missing (precondition 3)', () => {
    const parsed = file({
      property: block('property', { external: true, parts: [] }, { external: true }),
    });
    expect(codes(parsed, 'CC-14')).toHaveLength(0);
  });

  it('is silent for a non-deal document profile (precondition 2)', () => {
    const parsed = file({}, { document_profile: 'market-data-v1' });
    expect(codes(parsed, 'CC-14')).toHaveLength(0);
  });

  it('fires for the explicit deal-underwriting profile', () => {
    const parsed = file({}, { document_profile: 'deal-underwriting-v1' });
    expect(codes(parsed, 'CC-14')).toHaveLength(1);
  });

  it('is silent for a compiled UW Lite summary (precondition 1)', () => {
    const parsed = file({
      x_uw_lite_source: block('x_uw_lite_source', { representation: 'uw-lite-markdown' }),
    });
    expect(codes(parsed, 'CC-14')).toHaveLength(0);
  });

  it('never coincides with CC-13 — a missing section is one defect', () => {
    const result = validateUWFile(file({}, { deal_stage: 'full_underwrite' }));
    const emitted = result.issues.map((i) => i.code);
    expect(emitted).toContain('CC-14');
    expect(emitted).not.toContain('CC-13');
  });
});

describe('validateUWFile — DQ-06 declared-stage section gaps (RFC 0028)', () => {
  it('names each missing required section at its first stage, at info', () => {
    const parsed = file(
      { property: block('property', { address: '1 Main St' }) },
      { deal_stage: 'term_sheet' },
    );
    const found = codes(parsed, 'DQ-06');
    expect(found.map((i) => i.section).sort()).toEqual(['borrower_sponsor', 'debt_structure', 'rent_roll']);
    for (const issue of found) {
      expect(issue.severity).toBe('info');
      expect(issue.message).toContain('term_sheet requires');
    }
    // info never degrades the verdict past what warnings already say
    expect(validateUWFile(parsed).overall_status).not.toBe('errors');
  });

  it('suppresses its property entry when CC-14 fired — one defect, one diagnostic', () => {
    const parsed = file({}, { deal_stage: 'screening' });
    expect(codes(parsed, 'CC-14')).toHaveLength(1);
    const sections = codes(parsed, 'DQ-06').map((i) => i.section);
    expect(sections).not.toContain('property');
    expect(sections).toEqual([]);
  });

  it('still lists property when CC-14 was silenced by a precondition', () => {
    // A compiled Lite summary declaring a stage: CC-14 stays quiet, so the
    // stage-readiness gap on property is DQ-06's to report.
    const parsed = file(
      { x_uw_lite_source: block('x_uw_lite_source', { representation: 'uw-lite-markdown' }) },
      { deal_stage: 'screening' },
    );
    expect(codes(parsed, 'CC-14')).toHaveLength(0);
    expect(codes(parsed, 'DQ-06').map((i) => i.section)).toContain('property');
  });

  it('is silent when no deal_stage is declared — no claim to check', () => {
    expect(codes(file({}), 'DQ-06')).toHaveLength(0);
  });

  it('is silent for a fully stage-ready document', () => {
    const parsed = file(
      {
        property: block('property', { address: '1 Main St' }),
        debt_structure: block('debt_structure', { loan_amount: 1 }),
        validation: block('validation', {}),
      },
      { deal_stage: 'screening' },
    );
    expect(codes(parsed, 'DQ-06')).toHaveLength(0);
  });

  it('operating_statement is required at full_underwrite and counts through its t12 variant', () => {
    // RFC 0028 decision (a): §5.1 always listed operating_statement; the
    // stage table now checks it, and a multi-variant section satisfies it.
    expect(STAGE_REQUIREMENTS.full_underwrite.required_sections).toContain('operating_statement');
    const sections: Record<string, UWBlock> = {};
    for (const id of STAGE_REQUIREMENTS.full_underwrite.required_sections) {
      if (id !== 'operating_statement') sections[id] = block(id, {});
    }
    const missingOS = file(sections, { deal_stage: 'full_underwrite' });
    expect(codes(missingOS, 'DQ-06').map((i) => i.section)).toEqual(['operating_statement']);

    const withVariant = {
      ...sections,
      operating_statement: { t12: block('operating_statement', { egi: 1 }, { variant: 't12' }) },
    } as unknown as Record<string, UWBlock>;
    expect(codes(file(withVariant, { deal_stage: 'full_underwrite' }), 'DQ-06')).toHaveLength(0);
  });

  it('stage_readiness reflects the operating_statement requirement too', () => {
    const sections: Record<string, UWBlock> = {};
    for (const id of STAGE_REQUIREMENTS.full_underwrite.required_sections) {
      if (id !== 'operating_statement') sections[id] = block(id, {});
    }
    const readiness = validateUWFile(file(sections, { deal_stage: 'full_underwrite' })).stage_readiness;
    expect(readiness.full_underwrite).toBe(false);
  });
});

// ─── RFC 0029: class overlays ────────────────────────────────────────────────

describe('requiredSectionsFor — class overlays (RFC 0029)', () => {
  const STAGES = Object.keys(STAGE_REQUIREMENTS) as (keyof typeof STAGE_REQUIREMENTS)[];

  it('an unlisted or unrecognized class takes the base list verbatim, every stage', () => {
    for (const stage of STAGES) {
      const base = STAGE_REQUIREMENTS[stage].required_sections;
      expect(requiredSectionsFor(stage, 'office')).toEqual(base);
      expect(requiredSectionsFor(stage, 'specialty_facility')).toEqual(base);
      // RFC 0080: the new builtins take the base lists verbatim, like
      // multifamily — §5.1's overlay set stays exactly land and mixed_use.
      expect(requiredSectionsFor(stage, 'data_center')).toEqual(stage === 'scope' ? base : [...base, 'dc_capacity']);
      expect(requiredSectionsFor(stage, 'manufactured_housing')).toEqual(stage === 'scope' ? base : [...base, 'mhc_sites']);
      expect(requiredSectionsFor(stage)).toEqual(base);
    }
  });

  it('land is exempt from rent_roll and operating_statement at every stage, and nothing stands in', () => {
    for (const stage of STAGES) {
      const resolved = requiredSectionsFor(stage, 'land');
      const base = STAGE_REQUIREMENTS[stage].required_sections;
      expect(resolved).not.toContain('rent_roll');
      expect(resolved).not.toContain('operating_statement');
      const exempted: string[] = base.filter((s) => s === 'rent_roll' || s === 'operating_statement');
      expect(resolved.length).toBe(base.length - exempted.length);
      expect(resolved).toEqual(base.filter((s) => !exempted.includes(s)));
    }
  });

  it('mixed_use substitutes components for both, required once (the dedup)', () => {
    const resolved = requiredSectionsFor('full_underwrite', 'mixed_use');
    expect(resolved).not.toContain('rent_roll');
    expect(resolved).not.toContain('operating_statement');
    expect(resolved.filter((s) => s === 'components')).toHaveLength(1);
    // two sections replaced, one substitute added
    expect(resolved.length).toBe(STAGE_REQUIREMENTS.full_underwrite.required_sections.length - 1);
  });

  it('a substitution is checkable: components is required where the replaced sections were', () => {
    // rent_roll enters the base lists at term_sheet, so the substitute must
    // be required from term_sheet up and absent below it.
    expect(requiredSectionsFor('screening', 'mixed_use')).not.toContain('components');
    expect(requiredSectionsFor('term_sheet', 'mixed_use')).toContain('components');
    expect(requiredSectionsFor('monitoring', 'mixed_use')).toContain('components');
  });

  it('property is never exempt or substituted for any class in the registry', () => {
    for (const overlay of Object.values(STAGE_SECTION_OVERLAYS)) {
      expect(overlay?.exempt ?? []).not.toContain('property');
      expect(Object.keys(overlay?.substitute ?? {})).not.toContain('property');
    }
  });
});

describe('DQ-06 and stage_readiness respect the overlays (RFC 0029)', () => {
  const landSections = (): Record<string, UWBlock> => {
    const sections: Record<string, UWBlock> = {};
    for (const id of requiredSectionsFor('full_underwrite', 'land')) sections[id] = block(id, {});
    return sections;
  };

  it('a land deal reaches full_underwrite without rent_roll or operating_statement', () => {
    const parsed = file(landSections(), { asset_class: 'land', deal_stage: 'full_underwrite' });
    expect(codes(parsed, 'DQ-06')).toHaveLength(0);
    expect(validateUWFile(parsed).stage_readiness.full_underwrite).toBe(true);
  });

  it('the same sections under an office class still owe rent_roll and operating_statement — no loophole', () => {
    const parsed = file(landSections(), { asset_class: 'office', deal_stage: 'full_underwrite' });
    const missing = codes(parsed, 'DQ-06').map((i) => i.section).sort();
    expect(missing).toEqual(['operating_statement', 'rent_roll']);
    expect(validateUWFile(parsed).stage_readiness.full_underwrite).toBe(false);
  });

  it('mixed_use: a present components section satisfies the substitution; an absent one is named', () => {
    const sections: Record<string, UWBlock> = {};
    for (const id of requiredSectionsFor('full_underwrite', 'mixed_use')) sections[id] = block(id, {});
    const satisfied = file(sections, { asset_class: 'mixed_use', deal_stage: 'full_underwrite' });
    expect(codes(satisfied, 'DQ-06')).toHaveLength(0);

    const { components: _dropped, ...withoutComponents } = sections;
    const missing = file(withoutComponents, { asset_class: 'mixed_use', deal_stage: 'full_underwrite' });
    const named = codes(missing, 'DQ-06').map((i) => i.section);
    expect(named).toEqual(['components']);
    expect(named).not.toContain('rent_roll');
  });

  it('CC-14 still fires on a property-less land deal — property is never exempt', () => {
    const parsed = file({}, { asset_class: 'land', deal_stage: 'scope' });
    expect(codes(parsed, 'CC-14')).toHaveLength(1);
  });
});

describe('DQ-06 treats the RFC 0080 builtins exactly like multifamily', () => {
  // The format spec's §5.1 overlay set is exhaustive (land, mixed_use). A data
  // center's dc_capacity or a park's mhc_sites never stands in for rent_roll.
  const fullUnderwrite = (): Record<string, UWBlock> => {
    const sections: Record<string, UWBlock> = {};
    for (const id of STAGE_REQUIREMENTS.full_underwrite.required_sections) sections[id] = block(id, {});
    return sections;
  };

  it('has no overlay entry for either new class', () => {
    expect(Object.keys(STAGE_SECTION_OVERLAYS).sort()).toEqual(['data_center', 'land', 'manufactured_housing', 'mixed_use']);
  });

  for (const [assetClass, classSection] of [
    ['multifamily', null],
    ['data_center', 'dc_capacity'],
    ['manufactured_housing', 'mhc_sites'],
  ] as const) {
    it(`${assetClass}: a missing rent_roll fires DQ-06 and blocks term_sheet readiness`, () => {
      const sections = fullUnderwrite();
      delete sections.rent_roll;
      if (classSection) sections[classSection] = block(classSection, {});
      const parsed = file(sections, { asset_class: assetClass, deal_stage: 'full_underwrite', uw_version: '3.0' });
      const dq06 = codes(parsed, 'DQ-06');
      expect(dq06.map((i) => i.section)).toEqual(['rent_roll']);
      expect(dq06[0]!.severity).toBe('info');
      const readiness = validateUWFile(parsed).stage_readiness;
      expect(readiness.screening).toBe(true);
      expect(readiness.term_sheet).toBe(false);
      expect(readiness.full_underwrite).toBe(false);
    });

    it(`${assetClass}: with rent_roll present no DQ-06 fires at full_underwrite`, () => {
      const sections = fullUnderwrite();
      if (classSection) sections[classSection] = block(classSection, {});
      const parsed = file(sections, { asset_class: assetClass, deal_stage: 'full_underwrite', uw_version: '3.0' });
      expect(codes(parsed, 'DQ-06')).toHaveLength(0);
      expect(validateUWFile(parsed).stage_readiness.full_underwrite).toBe(true);
    });
  }
});

describe('RFC 0136 partial records', () => {
  it('accepts frontmatter identity and zero quick price only with a stated property and absent valuation', () => {
    const property = block('property', {});
    property.content = { year_built: 1975 };
    const parsed = file({ property }, { property_address: 'A', quick_metrics: { purchase_price: 0 }, deal_stage: 'screening' });
    expect(validateUWFile(parsed).stage_readiness).toMatchObject({ scope: true, screening: true, term_sheet: false });
    expect(codes(parsed, 'DQ-06')).toEqual([]);
    property.content = { _notes: 'empty' };
    expect(codes(parsed, 'DQ-06').map(i => i.section)).toEqual(['property']);
    property.content = { year_built: 1975 };
    parsed.sections.valuation = block('valuation', { purchase_price: null });
    expect(validateUWFile(parsed).stage_readiness.screening).toBe(false);
  });

  it('resolves block-only class for both scope size and screening overlays', () => {
    const property = block('property', {});
    property.content = { address: { street: 'A' }, asset_class: 'data_center', critical_it_load_kw: 1 };
    const parsed = file({ property }, { asset_class: undefined, property_address: 'A', deal_stage: 'screening' });
    expect(validateUWFile(parsed).stage_readiness).toMatchObject({ scope: true, screening: false });
    expect(codes(parsed, 'DQ-06').map(i => i.section)).toEqual(['dc_capacity']);
    expect(codes(parsed, 'CHK-02')).toEqual([]);
  });

  it('rejects conflicting identities without choosing either class overlay', () => {
    const parsed = file({ property: block('property', { asset_class: 'data_center' }) },
      { asset_class: 'manufactured_housing', property_address: 'B', deal_stage: 'screening' });
    const result = validateUWFile(parsed);
    expect(result.errors.filter(i => i.code === 'CHK-02').map(i => i.field).sort()).toEqual(['address', 'asset_class']);
    expect(result.stage_readiness.scope).toBe(false);
    expect(codes(parsed, 'DQ-06')).toEqual([]);
  });

  it('reports inherited field gaps once at info, including missing principals in a stated section', () => {
    const parsed = file({ property: block('property', { address: null }),
      borrower_sponsor: block('borrower_sponsor', { principals: [{}] }) }, { deal_stage: 'closing' });
    const gaps = codes(parsed, 'DQ-04');
    expect(gaps.map(i => i.field)).toEqual(['address', 'principals']);
    expect(gaps.every(i => i.severity === 'info')).toBe(true);
    expect(codes(parsed, 'DQ-06').filter(i => i.section === 'debt_structure').map(i => i.message))
      .toEqual([expect.stringContaining('term_sheet')]);
  });

  it('keeps declared and caller gaps when either stage is later', () => {
    const parsed = file({ property: block('property', {}) }, { deal_stage: 'screening' });
    for (const stage of ['term_sheet', 'scope'] as const) {
      const result = validateUWFile(parsed, undefined, undefined, { stage });
      expect(result.info.filter(i => i.code === 'DQ-06')).toHaveLength(3);
      parsed.frontmatter.deal_stage = 'term_sheet';
    }
  });

  it('exempts debt through monitoring only for explicit all_equity', () => {
    const sections = Object.fromEntries(STAGE_REQUIREMENTS.monitoring.required_sections
      .filter(id => !['debt_structure', 'validation', 'preliminary_sizing'].includes(id)).map(id => [id, block(id, {})]));
    for (const financing_scope of [undefined, 'financed', 'all_equity']) {
      const parsed = file(sections, { financing_scope, deal_stage: 'monitoring' });
      expect(validateUWFile(parsed).stage_readiness.monitoring).toBe(financing_scope === 'all_equity');
      expect(codes(parsed, 'DQ-06').map(i => i.section)).toEqual(financing_scope === 'all_equity' ? [] : ['debt_structure']);
    }
  });
});

it('reports missing scope evidence independently of an empty property scaffold', () => {
  const property = block('property', {});
  property.content = {};
  const parsed = file({ property }, { deal_stage: 'screening' });
  expect(codes(parsed, 'DQ-04').map(i => i.field)).toEqual([
    'address', 'property.rentable_square_feet|valuation.purchase_price|frontmatter.quick_metrics.purchase_price',
  ]);
  expect(codes(parsed, 'DQ-06').map(i => i.section)).toEqual(['property']);
});

it('requires an unambiguous property even with complete frontmatter evidence', () => {
  const parsed = file({}, { property_address: 'A', quick_metrics: { purchase_price: 1 } });
  parsed.sections.property = { a: block('property', {}), b: block('property', {}) };
  expect(validateUWFile(parsed).stage_readiness.scope).toBe(false);
  expect(codes(parsed, 'DQ-04')).toEqual([]);
});

it('compares streets with streets and complete addresses with complete addresses', () => {
  const check = (address: unknown, summary: string) => codes(file({ property: block('property', { address }) }, { property_address: summary }), 'CHK-02');
  const vectors: [string, string, boolean][] = JSON.parse(readFileSync(
    new URL('../../../conformance/vectors/address-comparison.json', import.meta.url), 'utf8'));
  for (const [local, summary, conflict] of vectors) {
    expect(check(local, summary)).toHaveLength(conflict ? 1 : 0);
  }
  expect(check('A, Phoenix AZ', 'A')).toEqual([]);
  expect(check({ street: 'A', city: 'Phoenix' }, 'A, Phoenix')).toEqual([]);
  expect(check('A, Tucson', 'A, Phoenix')).toHaveLength(1);
  expect(check('AB, Phoenix', 'A')).toHaveLength(1);
});
