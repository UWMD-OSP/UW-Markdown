import { isDebtTranche, type Tranche } from './capital-stack.js';
import { resolveRoleBlock } from './block-roles.js';
import { ruleSetFor } from './rule-sets.js';
import { hasBlockShape } from './block-kind.js';
import { claimChecks, type AssessmentCheck, type AssessmentRequest } from './claim-checks.js';
import { isCoverage, retired, splitIds } from './coverage-checks.js';
import { diagnostic, lookupDiagnostic, type Diagnostic } from './diagnostics.js';
import { canonicalize } from './integrity-canonical.js';
import { assertFrontmatterScopes, blockPayload, parseUWFile, UWMDParseError } from './parser.js';
import { finite, pointerOf, proFormaAddressResolver, record } from './pro-forma-address.js';
import { verifyProForma } from './pro-forma.js';
import { resolvePointer } from './pointers.js';
import { STANDARD_SECTION_IDS, STAGE_REQUIREMENTS } from './protocol.js';
import type {
  CrossCheckCoverage,
  DealFlag,
  DealStage,
  ParsedUWFile,
  StageReadiness,
  UWBlock,
  ValidationMessage,
} from './types.js';
import { validateUWFile } from './validator.js';

export interface AssessmentOptions {
  stage?: DealStage;
  requests?: readonly AssessmentRequest[];
  intake?: readonly { path: string; unit: string }[];
}
export interface InventoryEntry {
  path: string;
  state: 'present' | 'not_present';
  stated: boolean;
  assessment?: 'not_checkable';
  reason?: 'no_applicable_formula';
}
export interface RecordAssessment {
  registry_version: '1.0';
  valid: boolean | null;
  stage: DealStage | null;
  origin: 'declared' | 'requested' | null;
  ready: boolean | null;
  readiness: StageReadiness | null;
  inventory: InventoryEntry[];
  diagnostics: Diagnostic[];
  flags: (Omit<DealFlag, 'section' | 'field'> & { path: string })[];
  skipped: Record<string, CrossCheckCoverage>;
  checks: AssessmentCheck[];
  arithmetic: AssessmentCheck['state'] | null;
}

const escapeKey = (key: string) => key.replaceAll('~', '~0').replaceAll('/', '~1');
const sectionPath = (section: string) => `/sections/${escapeKey(section)}`;
const utf8 = new TextEncoder();
function compare(a: string, b: string) {
  const x = utf8.encode(a);
  const y = utf8.encode(b);
  for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] !== y[i]) return x[i]! - y[i]!;
  return x.length - y.length;
}
export function ordered(issues: Diagnostic[]) {
  const keyed = new Map<string, Diagnostic>();
  for (const issue of issues) {
    const key = [issue.path, issue.code, issue.capability, issue.period ?? '', canonicalize(issue.params)].join('\0');
    keyed.set(key, issue);
  }
  return [...keyed.keys()].sort(compare).map((key) => keyed.get(key)!);
}
function stated(value: unknown): boolean {
  return value != null && (typeof value !== 'object' || Object.values(value).some(stated));
}
function* current(doc: ParsedUWFile) {
  for (const [section, entry] of Object.entries(doc.sections)) {
    const base = sectionPath(section);
    if (hasBlockShape(entry)) yield { section, path: base, block: entry as UWBlock };
    else
      for (const [variant, block] of Object.entries(entry as Record<string, UWBlock>)) {
        yield { section, path: `${base}/${escapeKey(variant)}`, block };
      }
  }
}

// Convert the validator's internal selectors at the boundary, never by reading messages.
function issuePath(doc: ParsedUWFile, { section, field }: Pick<ValidationMessage, 'section' | 'field'>) {
  const parts = (field ?? '')
    .replace(/\[([^\]]+)\]/g, '.$1')
    .split('.')
    .filter(Boolean);
  if (parts[0] === section) parts.shift();
  if (!section) return '';
  if (section === 'frontmatter') return ['/frontmatter', ...parts.map(escapeKey)].join('/');
  const base = sectionPath(section);
  const entry = doc.sections[section];
  if (!entry || !parts.length) return base;
  if (hasBlockShape(entry)) return [`${base}/content`, ...parts.map(escapeKey)].join('/');
  const variants = Object.keys(entry);
  if (variants.length === 1 && !Object.hasOwn(entry, parts[0]!))
    return [`${base}/${escapeKey(variants[0]!)}/content`, ...parts.map(escapeKey)].join('/');
  if (!Object.hasOwn(entry, parts[0]!)) return base;
  return [`${base}/${escapeKey(parts.shift()!)}/content`, ...parts.map(escapeKey)].join('/');
}
function validationDiagnostic(doc: ParsedUWFile, issue: ValidationMessage): Diagnostic {
  const { code, message, severity } = issue;
  const path = issuePath(doc, issue);
  if (issue.stage) {
    const one_of = issue.field?.includes('|') ? issue.field.split('|').map(selector => {
      const [section, ...fields] = selector.split('.');
      if (section === 'frontmatter') return ['/frontmatter', ...fields.map(escapeKey)].join('/');
      const selected = resolveRoleBlock(doc.sections[section!], section!);
      const variant = selected.state === 'resolved' ? selected.variant : undefined;
      const base = sectionPath(section!) + (variant === undefined ? '' : `/${escapeKey(variant)}`);
      return [`${base}/content`, ...fields.map(escapeKey)].join('/');
    }) : undefined;
    return diagnostic(code, one_of?.[0] ?? path, {stage: issue.stage, ...(one_of && {one_of})}, 'readiness', message);
  }
  if (code === 'CHK-02')
    return diagnostic(
      code,
      path,
      {
        conflicting_path:
          issue.field === 'address' ? '/frontmatter/property_address' : '/frontmatter/asset_class',
      },
      'identity',
      message,
    );
  return { ...diagnostic(code, path, {}, undefined, message), severity };
}
function admission(doc: ParsedUWFile): Diagnostic[] {
  const issues: Diagnostic[] = [];
  const fm = doc.frontmatter;
  const numeric = (body: Record<string, unknown>, base: string) => {
    for (const [key, value] of Object.entries(body)) {
      if (
        value == null ||
        ![
          'loan_amount',
          'annual_debt_service',
          'monthly_debt_service',
          ...splitIds,
          'ltv',
          'ltc',
        ].includes(key)
      )
        continue;
      const constraint =
        typeof value !== 'number' || !Number.isFinite(value)
          ? 'decimal_grammar'
          : key === 'loan_amount' && value < 0
            ? 'nonnegative'
            : null;
      if (constraint) issues.push(diagnostic('NUM-02', `${base}/${key}`, { constraint }, 'validate'));
    }
  };
  function rejectRetired(body: unknown, base: string) {
    if (!record(body)) return;
    for (const key of Object.keys(body)) {
      const metric = key === 'binding_constraint' ? body[key] : key;
      if (typeof metric === 'string' && retired.has(metric))
        issues.push(diagnostic('CHK-03', `${base}/${key}`, { metric }));
    }
  }
  rejectRetired(fm.quick_metrics, '/frontmatter/quick_metrics');
  numeric(fm.quick_metrics ?? {}, '/frontmatter/quick_metrics');
  for (const { section, block, path } of current(doc)) {
    if (['valuation','debt_structure','noi_model','rent_roll','property','components','dc_capacity',
      'dc_power','dc_revenue','mhc_sites','hotel_metrics','hotel_food_beverage'].includes(section))
      rejectRetired(block.content, `${path}/content`);
    if (section === 'debt_structure' && block.content) {
      numeric(block.content, `${path}/content`);
      const sizing = block.content.sizing_metrics;
      rejectRetired(sizing, `${path}/content/sizing_metrics`);
      if (record(sizing)) rejectRetired(sizing.inplace, `${path}/content/sizing_metrics/inplace`);
      const stress = block.content.stress_dscr;
      if (record(stress)) for (const key of ['plus_100bps', 'plus_200bps', 'plus_300bps'])
        rejectRetired(stress[key], `${path}/content/stress_dscr/${key}`);
    }
  }
  return issues;
}
function units(doc: ParsedUWFile, intake: NonNullable<AssessmentOptions['intake']>): Diagnostic[] {
  if (!intake.length) return [];
  const local = resolveRoleBlock(doc.sections.property, 'property').block?.content.asset_class;
  const front = doc.frontmatter.asset_class;
  const asset = front && local && front !== local ? undefined : front || local;
  const dict = ruleSetFor(doc).metric_dictionary;
  const metrics = [...dict.calculations, ...dict.size_intensives].filter(m => m.asset_classes.some(a => a === asset));
  const declarations = new Map<string, string>();
  const issues: Diagnostic[] = [];
  for (const { path, unit } of intake) {
    if (!/^(?:\/(?:[^~/]|~[01])*)+$/.test(path) || !unit) throw new TypeError('Invalid intake path or unit');
    const field = path.split('/').at(-1)!;
    const currency = doc.frontmatter.currency_code || undefined;
    const period = ['base_rent_annual', 'annual_debt_service'].includes(field) ? 'year'
      : ['base_rent_monthly', 'monthly_debt_service'].includes(field) ? 'month' : undefined;
    const coverage = field === 'value' ? path.split('/').at(-3)! : field;
    const registered = isCoverage(coverage) && (path.startsWith('/frontmatter/quick_metrics/') ||
      /^\/sections\/debt_structure\/(?:[^/]+\/)?content\/(?:sizing_metrics\/(?:inplace\/)?|stress_dscr\/plus_[123]00bps\/)[^/]+\/\d+\/value$/.test(path))
      ? (coverage.startsWith('dscr_') ? 'x' : '%')
      : path === `/frontmatter/quick_metrics/${field}` ? metrics.find(m => m.id === field)?.unit : undefined;
    const money = registered === '$' || ['loan_amount', 'purchase_price', 'equity_required'].includes(field);
    const expected = (period ? currency && `${currency}/${period}` : money ? currency : registered) ?? declarations.get(path);
    if (expected && expected !== unit)
      issues.push(diagnostic('UNIT-01', path, { expected_unit: expected, actual_unit: unit }));
    declarations.set(path, unit);
  }
  return issues;
}

const ratios = /^(?:dscr|ltv|ltc|debt_yield|loan_per)(?:_|$)/;
function* debtEvidence(value: unknown, path: string): Generator<string> {
  if (!value || typeof value !== 'object') return;
  for (const [key, item] of Object.entries(value)) {
    if (key.startsWith('_')) continue;
    const next = `${path}/${escapeKey(key)}`;
    if (
      typeof item === 'number' &&
      (ratios.test(key) ||
        (['loan_amount', 'debt_proceeds', 'loan_balance'].includes(key) && item > 0) ||
        (['annual_debt_service', 'monthly_debt_service', 'debt_service', 'debt_payment'].includes(key) &&
          item !== 0))
    )
      yield next;
    else yield* debtEvidence(item, next);
  }
}
function applyScopes(doc: ParsedUWFile, checks: AssessmentCheck[]) {
  const { financing_scope, distribution_scope, quick_metrics } = doc.frontmatter;
  const debt = [...debtEvidence(quick_metrics, '/frontmatter/quick_metrics')];
  const partners: string[] = [];
  for (const { section, path, block } of current(doc)) {
    const payload = blockPayload(block);
    if (['debt_structure', 'sources_uses', 'cash_flow_series', 'capital_stack'].includes(section)) {
      debt.push(...debtEvidence(payload, `${path}/content`));
    }
    if (section === 'capital_stack' && Array.isArray(block.content.tranches)) {
      block.content.tranches.forEach((row: Tranche, index: number) => {
        if (row && isDebtTranche(row) && row.amount > 0) debt.push(`${path}/content/tranches/${index}/amount`);
      });
    }
    if (section === 'ownership' || section === 'capital_stack') {
      for (const key of ['partner_allocations', 'gp_share', 'lp_share', 'gp_allocation', 'lp_allocation']) {
        if (stated(block.content[key])) partners.push(`${path}/content/${key}`);
      }
    }
    if (section === 'distribution_waterfall' && stated(payload)) partners.push(path);
  }
  function exclude(scope: string, conflicts: string[], applies: (id: string) => boolean) {
    const predicate = `/frontmatter/${scope}`;
    const affected = checks.filter((c) => applies(c.check));
    for (const c of affected) if (c.stated != null) conflicts.push(c.path);
    const diagnostics = ordered(
      conflicts.map((conflicting_path) => diagnostic('CHK-02', predicate, { conflicting_path })),
    );
    if (diagnostics.length) checks.push({ check: scope, path: predicate, state: 'failed', diagnostics });
    for (const c of affected) {
      delete c.computed;
      c.state = diagnostics.length ? 'failed' : 'not_applicable';
      c.predicate = predicate;
      c.diagnostics = diagnostics;
    }
  }
  if (financing_scope === 'all_equity') exclude('financing_scope', debt, (id) => ratios.test(id));
  if (distribution_scope === 'single_owner')
    exclude('distribution_scope', partners, (id) => ['waterfall', 'distribution_waterfall'].includes(id));
}
// A base assessment inventories explicit L1 claims but cannot claim the optional
// profile. Reuse the model resolver, including current extension wrappers.
function profileInventory(doc: ParsedUWFile, checks: AssessmentCheck[]) {
  const resolver = proFormaAddressResolver(doc, false);
  const inputs = new Set<string>();
  for (const { section, path, block } of current(doc)) {
    if (section !== 'dcf') continue;
    const claim = block.content.pro_forma;
    if (!record(claim)) continue;
    const base = `${path}/content`;
    const targets = new Map<
      string,
      { value: unknown; origins: Set<string>; asserted: boolean; period?: string }
    >();
    function add(target: string, value: unknown, origin: string, asserted: boolean, period?: string) {
      const item = targets.get(target) ?? { value, origins: new Set<string>(), asserted: false, period };
      item.origins.add(origin);
      item.asserted ||= asserted;
      targets.set(target, item);
    }
    function walk(value: unknown, at: string, period?: string) {
      if (finite(value)) add(at, value, at, true, period);
      else if (value && typeof value === 'object')
        for (const [key, child] of Object.entries(value)) {
          if (key.startsWith('_') || (at === base && key === 'pro_forma')) continue;
          const row = Array.isArray(value) && record(child) ? child : undefined;
          walk(
            child,
            at + pointerOf([key]),
            typeof row?.period === 'string'
              ? row.period
              : Number.isInteger(row?.year)
                ? `Y${row?.year}`
                : period,
          );
        }
    }
    walk(blockPayload(block), base);
    function bind(address: unknown, origin: string, asserted: boolean) {
      try {
        const { target, value } = resolver.resolve(address);
        const at = pointerOf(target.block_address as (string | number)[]) + target.target_pointer;
        if (asserted || finite(value)) add(at, value, origin, asserted, target.period_key ?? undefined);
      } catch {
        // Preserve even a declaration whose address cannot resolve.
        add(origin, undefined, origin, true);
      }
    }
    if (Array.isArray(claim.rows))
      claim.rows.forEach((row, i) => {
        if (record(row))
          bind(row.address, `${base}/pro_forma/rows/${i}`, row.kind !== 'input' && row.kind !== 'assumption');
      });
    if (Array.isArray(claim.relationships))
      claim.relationships.forEach((rel, i) => {
        if (!record(rel)) return;
        const origin = `${base}/pro_forma/relationships/${i}`;
        bind(rel.target, origin, true);
        if (Array.isArray(rel.inputs))
          rel.inputs.forEach((input, j) => {
            if (record(input)) bind(input.address, `${origin}/inputs/${j}`, false);
          });
      });
    // Reuse L1's semantic collision detection. A conflicting relationship
    // cannot turn a native failure into a pass or change its operands.
    const conflicts = new Set<string>();
    if (Array.isArray(claim.relationships) && claim.relationships.length &&
        checks.some(c => targets.has(c.path))) {
      try {
        const profile = verifyProForma(doc, { claimVariant: block.annotation.variant ?? undefined });
        for (const { target, reasons } of profile.assertions) {
          if (target && Array.isArray(target.block_address) && reasons.includes('relationship_collision'))
            conflicts.add(pointerOf(target.block_address) + target.target_pointer);
        }
      } catch {
        // Malformed declarations retain their origins in the base inventory.
      }
    }
    for (const [target, item] of targets) {
      const existing = checks.find((c) => c.path === target);
      if (existing && conflicts.has(target)) {
        if (existing.state !== 'failed') existing.state = 'unverifiable';
        existing.diagnostics.push(diagnostic('REQ-05', target, { rule: 'relationship_collision' }));
      }
      if (existing)
        existing.origins = [...new Set([target, ...(existing.origins ?? []), ...item.origins])].sort(compare);
      else if (!item.asserted) inputs.add(target);
      else
        checks.push({
          check: 'pro-forma',
          path: target,
          state: 'unverifiable',
          origins: [...item.origins].sort(compare),
          ...(item.period ? { period: item.period } : {}),
          ...(finite(item.value) ? { stated: item.value } : {}),
          diagnostics: [diagnostic('REQ-05', target, { rule: 'pro-forma/L1' })],
        });
    }
  }
  return inputs;
}
function* extensionBlocks(doc: ParsedUWFile) {
  for (const [id, entry] of Object.entries(doc.extensions)) {
    const base = `/extensions/${escapeKey(id)}`;
    if (entry.mode === 'single') yield { id, path: `${base}/block`, block: entry.block };
    else for (const [i, part] of entry.blocks.entries()) yield { id, path: `${base}/blocks/${i}/block`, block: part.block };
  }
}
function inventory(doc: ParsedUWFile, checks: AssessmentCheck[], inputs: Set<string>) {
  const entries = new Map<string, InventoryEntry>();
  function add(path: string, present: boolean, asserted: boolean) {
    entries.set(path, { path, state: present ? 'present' : 'not_present', stated: asserted });
  }
  for (const id of STANDARD_SECTION_IDS)
    if (!Object.hasOwn(doc.sections, id)) add(sectionPath(id), false, false);
  for (const { path, block } of current(doc)) add(path, true, stated(blockPayload(block)));
  for (const { path, block } of extensionBlocks(doc)) add(path, true, stated(blockPayload(block)));
  for (const path of inputs) add(path, true, true);
  for (const c of checks) {
    if (entries.has(c.path)) continue;
    try {
      add(c.path, true, stated(resolvePointer(doc, c.path)));
    } catch {
      add(c.path, false, false);
    }
  }
  for (const [key, value] of Object.entries(doc.frontmatter.quick_metrics ?? {})) {
    const path = `/frontmatter/quick_metrics/${escapeKey(key)}`;
    if (entries.has(path)) continue;
    if (splitIds.some(id => key === id + (id.startsWith('dscr_') ? '_dscr_debt_service' : '_balance')))
      add(path, true, stated(value));
    else if (!stated(value)) add(path, true, false);
    else entries.set(path, { path, state: 'present', stated: true,
      assessment: 'not_checkable', reason: 'no_applicable_formula' });
  }
  return [...entries.values()].sort((a, b) => compare(a.path, b.path));
}
function aggregate(checks: AssessmentCheck[]) {
  for (const state of ['failed', 'unverifiable', 'verified'] as const)
    if (checks.some((c) => c.state === state)) return state;
  return checks.length && checks.every((c) => c.state === 'not_applicable') ? 'not_applicable' : 'not_present';
}

/** Assess the current record only. Never infer a claim from a stage requirement. */
export function assessRecord(record: ParsedUWFile | string, options: AssessmentOptions = {}): RecordAssessment {
  if (options.stage !== undefined && (typeof options.stage !== 'string' || !Object.hasOwn(STAGE_REQUIREMENTS, options.stage)))
    throw new TypeError('Unknown assessment stage');
  const report: RecordAssessment = {
    registry_version: '1.0',
    valid: false,
    stage: options.stage ?? null,
    origin: options.stage ? 'requested' : null,
    ready: null,
    readiness: null,
    inventory: [],
    checks: [],
    arithmetic: null,
    diagnostics: [],
    flags: [],
    skipped: {},
  };
  let doc: ParsedUWFile;
  let validation: ReturnType<typeof validateUWFile>;
  try {
    doc = typeof record === 'string' ? parseUWFile(record) : record;
    assertFrontmatterScopes(doc.frontmatter);
    if (
      !options.stage &&
      doc.frontmatter.deal_stage &&
      Object.hasOwn(STAGE_REQUIREMENTS, doc.frontmatter.deal_stage)
    ) {
      report.stage = doc.frontmatter.deal_stage;
      report.origin = 'declared';
    }
    validation = validateUWFile(
      record,
      undefined,
      undefined,
      options.stage ? { stage: options.stage } : undefined,
    );
  } catch (error) {
    if (!(error instanceof UWMDParseError)) throw error;
    if (error.code === 'UNSUPPORTED_FORMAT_VERSION') {
      report.valid = null;
      report.diagnostics.push(diagnostic('REQ-05', '/frontmatter/uw_version', { rule: 'uw_version' }));
    } else if (lookupDiagnostic(error.code)) {
      const path = error.code === 'INVALID_FRONTMATTER_SCOPE' && error.feature ? `/frontmatter/${error.feature}` : '';
      const params = error.code === 'RESERVED_SELECTION_KEY' && error.line ? { line: error.line } : {};
      report.diagnostics.push(diagnostic(error.code, path, params));
    }
    else throw error;
    return report;
  }
  const issues = validation.issues.map((i) => validationDiagnostic(doc, i));
  report.diagnostics = ordered([...issues, ...admission(doc), ...units(doc, options.intake ?? [])]);
  report.flags = validation.deal_flags.map(({ field, section, ...flag }) => ({
    ...flag,
    path: issuePath(doc, { field, section }),
  }));
  report.skipped = Object.fromEntries(
    Object.entries(validation.coverage).filter(([, c]) => c.status === 'skipped'),
  );
  if (report.diagnostics.some((i) => i.severity === 'error')) return report;
  report.valid = true;
  report.readiness = validation.stage_readiness;
  report.ready = report.stage ? (report.readiness[report.stage] ?? null) : null;
  for (const r of options.requests ?? []) {
    if (
      !r ||
      typeof r.check !== 'string' ||
      !r.check ||
      !['compare', 'compute'].includes(r.mode ?? 'compare') ||
      (r.period !== undefined && (typeof r.period !== 'string' || !r.period)) ||
      (r.path !== undefined && (typeof r.path !== 'string' || !/^(?:\/(?:[^~/]|~[01])*)*$/.test(r.path)))
    ) {
      throw new TypeError('Invalid assessment request');
    }
  }
  const checks = claimChecks(doc, options.requests ?? []);
  const inputs = profileInventory(doc, checks);
  for (const { id, path, block } of extensionBlocks(doc)) {
    if (checks.some(c => c.check === id && c.path === path && c.period === undefined)) continue;
    if (id !== 'x_uw_lite_source' && stated(blockPayload(block))) {
      checks.push({ check: id, path, state: 'unverifiable', diagnostics: [diagnostic('REQ-05', path, { rule: id })] });
    }
  }
  applyScopes(doc, checks);
  for (const c of checks) {
    c.diagnostics = ordered(c.diagnostics.map(d => c.period && !d.period ? { ...d, period: c.period } : d));
  }
  report.checks = checks.sort(
    (a, b) => compare(a.path, b.path) || compare(a.check, b.check) || compare(a.period ?? '', b.period ?? ''),
  );
  report.inventory = inventory(doc, checks, inputs);
  report.arithmetic = aggregate(checks);
  return report;
}
