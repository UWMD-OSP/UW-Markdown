// RFC0092: inventory first, then relationships, then assertion accounting.
// Browser-safe, synchronous and read-only; no new digest or receipt subject.
import { parseUWFile, blockPayload } from './parser.js';
import { resolveSectionBlock } from './section-resolution.js';
import { validateUWFile } from './validator.js';
import { canonicalize } from './integrity-canonical.js';
import { assertDataDescriptors, assertJSONValue } from './json-admission.js';
import { BUILTIN_METRIC_DICTIONARY } from './metric-dictionary.js';
import { CalcError } from './calc/errors.js';
import { evaluateProFormaIdentity, unavailableIdentity, type ProFormaIdentityOutcome } from './calc/pro-forma-identities.js';
import { proFormaAddressResolver, record, finite, pointerOf, addressShape, compareProFormaTargets, type ResolvedProFormaAddress } from './pro-forma-address.js';
import { conventionChoice, effectiveConventions, validConventions, COVERAGE_SELECTORS, PRO_FORMA_REGISTRY, PRO_FORMA_FAMILIES } from './pro-forma-types.js';
import type { ProFormaAddress, ProFormaAssertion, ProFormaClaim, ProFormaFamily, ProFormaFinding, ProFormaLedger, ProFormaRelationship, ProFormaReport, ProFormaTarget } from './pro-forma-types.js';
import { toBuiltinAssetClass, type ParsedUWFile } from './types.js';
export * from './pro-forma-types.js';

export interface VerifyProFormaOptions {
  /** Select only the claim block; every relationship still selects its own exact peers. */
  claimVariant?: string;
  /** Current-model fractional numeric tokens keyed by the report's canonical assertion key.
   * Model operations never consult stale raw/rawJson text for precision. */
  numericTokens?: ReadonlyMap<string, string>;
}
interface Item {
  resolved?: ResolvedProFormaAddress;
  address: ProFormaAddress;
  origins: string[];
  families: string[];
  kinds: string[];
  bound: boolean;
  reasons: string[];
  relationshipIndexes: number[];
}
const allowedKeys = (v: Record<string, unknown>, keys: readonly string[]) => Object.keys(v).every(k => keys.includes(k));
const familyOf = (families: string[]): ProFormaFamily => {
  const set = new Set(families);
  return set.size === 1 && (PRO_FORMA_FAMILIES as readonly string[]).includes(families[0]!) ? families[0] as ProFormaFamily : 'unclassified';
};
// The statement owns its selector. It is never an authored L1 selector.
function coverageHome(r: ResolvedProFormaAddress) {
  const { parts, address: { section } } = r;
  const quick = section === 'frontmatter' && parts.length === 2 && parts[0] === 'quick_metrics';
  const id = parts.at(quick ? -1 : -3);
  if (typeof id !== 'string' || !Object.hasOwn(COVERAGE_SELECTORS, id)) return;
  const selector = COVERAGE_SELECTORS[id as keyof typeof COVERAGE_SELECTORS];
  if (quick) return { id, selector, sibling: ['quick_metrics', `${id}_${selector}`] };
  if (section !== 'debt_structure' || typeof parts.at(-2) !== 'number' || parts.at(-1) !== 'value') return;
  const prefix = pointerOf(parts.slice(0, -3));
  if (prefix === '/sizing_metrics' || prefix === '/sizing_metrics/inplace' ||
      (selector === 'dscr_debt_service' && /^\/stress_dscr\/plus_[123]00bps$/.test(prefix))) {
    return { id, selector, sibling: [...parts.slice(0, -1), selector] };
  }
}

function protectedHome(r: ResolvedProFormaAddress, assetClass: string): boolean {
  if (assetClass !== 'land' && toBuiltinAssetClass(assetClass) && coverageHome(r)) return true;
  const section = r.address.section;
  const p = r.address.pointer;
  if (section === 'dcf' && ['/returns/levered_irr', '/returns/unlevered_irr', '/returns/equity_multiple', '/returns/npv'].includes(p)) return true;
  if (section === 'capital_stack' && /^\/sizing\/\d+\/value$/.test(p)) return true;
  if (section === 'cash_flow_series' && ['/stated_metrics/total_net', '/stated_metrics/moic', '/stated_metrics/xnpv/value', '/stated_metrics/xirr'].includes(p)) return true;
  if (section === 'lease_up_schedule' && (/^\/schedule\/\d+\/net_cash_flow$/.test(p) || ['/stabilized_summary/occupied_sf', '/stabilized_summary/occupancy_rate'].includes(p))) return true;
  for (const c of BUILTIN_METRIC_DICTIONARY.calculations.filter(c => (c.asset_classes as readonly string[]).includes(assetClass))) {
    if (section === 'frontmatter' && p === pointerOf(['quick_metrics', c.id])) return true;
    if (Object.hasOwn(COVERAGE_SELECTORS, c.id)) continue;
    if (BUILTIN_METRIC_DICTIONARY.statement_bindings.output_sections.includes(section) && p === pointerOf([c.id])) return true;
    for (const alias of BUILTIN_METRIC_DICTIONARY.statement_bindings.aliases?.[c.id] ?? []) {
      const [s, ...parts] = alias.split('.');
      if (section === s && p === pointerOf(parts)) return true;
    }
  }
  return false;
}
const relationKeys = ['id', 'identity', 'procedure_version', 'target', 'inputs', 'unit', 'currency', 'conventions', 'selectors', 'applicability'];
const selectorKeys = ['over', 'through', 'period'];
function errorEvidence(error: unknown): ProFormaFinding['error'] {
  if (record(error) && record(error.proto)) return error.proto as unknown as NonNullable<ProFormaFinding['error']>;
  if (error instanceof CalcError) return error.proto;
  const e = error as { code?: string; message?: string };
  return e?.code ? { category: 'calc', code: e.code, message: e.message ?? e.code } : undefined;
}
export function verifyProForma(input: string | ParsedUWFile, options: VerifyProFormaOptions = {}): ProFormaReport {
  const source = typeof input === 'string';
  const frontmatterOrder = new Map<string, number>();
  let sourceMember = 0;
  const parsed = source ? parseUWFile(input, { onFrontmatterMember: path => { frontmatterOrder.set(JSON.stringify(path), sourceMember++); } }) : input;
  assertDataDescriptors(parsed);
  const block = resolveSectionBlock(parsed, 'dcf', options.claimVariant === undefined ? {} : { sectionVariants: { dcf: options.claimVariant } });
  const payload = block ? blockPayload(block) : undefined;
  const raw = record(payload) ? payload.pro_forma : undefined;
  try { assertJSONValue(raw); } catch { throw new CalcError('CALC-PRO-FORMA', 'An explicit JSON pro-forma claim is required.'); }
  if (!record(raw) || raw.profile !== 'pro-forma' || raw.level !== 'L1' || typeof raw.convention_registry !== 'string' ||
    !Array.isArray(raw.rows) || !Array.isArray(raw.relationships)) throw new CalcError('CALC-PRO-FORMA', 'Malformed or absent explicit pro-forma claim.');
  const claim = raw as unknown as ProFormaClaim;
  const resolver = proFormaAddressResolver(parsed, source, frontmatterOrder);
  const claimAddress = { section: 'dcf', variant: block!.annotation.variant ?? null, pointer: '/pro_forma' };
  const claimResolved = resolver.resolve(claimAddress);
  const items = new Map<string, Item>();
  const findings: ProFormaFinding[] = [];
  const exclusions: ProFormaReport['exclusions'] = [];
  const gaps: ProFormaReport['gaps'] = [];
  const addFinding = (code: string, reason: string, origins: string[], severity: 'error' | 'indeterminate' = 'error') =>
    findings.push({ code, severity, reason, origins });
  if (!allowedKeys(raw, ['profile', 'level', 'convention_registry', 'rows', 'relationships', 'conventions', 'timeline', 'ledger'])) addFinding('invalid_claim_member', 'unknown_semantic_member', ['/pro_forma']);
  if (claim.convention_registry !== PRO_FORMA_REGISTRY) addFinding('unsupported_registry', 'unsupported_registry', ['/pro_forma/convention_registry']);
  const recordChoices = parsed.frontmatter.conventions;
  if (!effectiveConventions(recordChoices)) addFinding('invalid_convention', 'unsupported_convention', ['/frontmatter/conventions']);
  if (claim.conventions !== undefined && !validConventions(claim.conventions)) addFinding('invalid_convention', 'unsupported_convention', ['/pro_forma/conventions']);
  if (claim.timeline !== undefined && !record(claim.timeline)) addFinding('invalid_timeline', 'invalid_timeline', ['/pro_forma/timeline']);
  const inventory = (address: unknown, origin: string, bound = false, authored?: Record<string, unknown>): Item => {
    let resolved: ResolvedProFormaAddress | undefined; let refusal: string | undefined;
    try { resolved = resolver.resolve(address); } catch (error) { refusal = errorEvidence(error)?.code ?? 'unresolved_target'; }
    const fallback = { ...claimAddress, pointer: origin };
    const key = resolved?.physical_key ?? JSON.stringify(['declaration', origin]);
    let item = items.get(key);
    if (!item) {
      item = { ...(resolved ? { resolved } : {}), address: resolved?.address ?? (addressShape(address) ? address : fallback),
        origins: [], families: [], kinds: [], bound: false, reasons: [], relationshipIndexes: [] };
      items.set(key, item);
    }
    if (!item.origins.includes(origin)) item.origins.push(origin);
    item.bound ||= bound;
    if (refusal && !item.reasons.includes(refusal)) item.reasons.push(refusal);
    if (authored) {
      item.families.push(typeof authored.family === 'string' ? authored.family : 'unclassified');
      if (typeof authored.kind === 'string') item.kinds.push(authored.kind);
      if (!allowedKeys(authored, ['address', 'family', 'kind']) ||
        (authored.kind !== undefined && !['computed', 'input', 'assumption'].includes(String(authored.kind)))) item.reasons.push('invalid_row_declaration');
    }
    return item;
  };
  const walk = (value: unknown, parts: Array<string | number>) => {
    if (finite(value)) { inventory({ ...claimAddress, pointer: pointerOf(parts) }, pointerOf(parts)); return; }
    if (Array.isArray(value)) value.forEach((v, i) => walk(v, [...parts, i]));
    else if (record(value)) for (const [k, v] of Object.entries(value)) {
      if (k === '_meta' || (parts.length === 0 && k === 'pro_forma')) continue;
      walk(v, [...parts, k]);
    }
  };
  walk(blockPayload(block!), []);
  claim.rows.forEach((row, i) => {
    const origin = `/pro_forma/rows/${i}`;
    if (!record(row)) { inventory(undefined, origin, false); addFinding('invalid_row', 'invalid_row', [origin]); return; }
    inventory(row.address, origin, false, row);
  });
  const pending: Array<{ item: Item; raw: unknown; rel?: ProFormaRelationship; inputs: Map<string, ResolvedProFormaAddress>; outcome?: ProFormaIdentityOutcome; valid: boolean; origins: string[]; excluded?: boolean }> = [];
  claim.relationships.forEach((declaration, i) => {
    const origin = `/pro_forma/relationships/${i}`;
    if (!record(declaration)) { inventory(undefined, origin, true); addFinding('invalid_relationship', 'invalid_relationship', [origin]); return; }
    const applicability = declaration.applicability;
    const item = inventory(declaration.target, origin, true);
    const inputs = new Map<string, ResolvedProFormaAddress>();
    let valid = allowedKeys(declaration, relationKeys) && declaration.procedure_version === '1' &&
      typeof declaration.identity === 'string' && typeof declaration.unit === 'string' && Array.isArray(declaration.inputs) &&
      (declaration.id === undefined || typeof declaration.id === 'string') &&
      (declaration.currency === undefined || typeof declaration.currency === 'string') &&
      (declaration.selectors === undefined || (record(declaration.selectors) && allowedKeys(declaration.selectors, selectorKeys))) &&
      (declaration.conventions === undefined || validConventions(declaration.conventions)) &&
      (applicability === undefined || (record(applicability) && allowedKeys(applicability, ['applicable', 'reason']) && typeof applicability.applicable === 'boolean' && (applicability.applicable || (typeof applicability.reason === 'string' && applicability.reason.length > 0))));
    for (const [j, binding] of (Array.isArray(declaration.inputs) ? declaration.inputs : []).entries()) {
      if (!record(binding) || typeof binding.role !== 'string' || !allowedKeys(binding, ['role', 'address']) || inputs.has(binding.role)) { valid = false; continue; }
      try {
        const r = resolver.resolve(binding.address); inputs.set(binding.role, r);
        if (finite(r.value)) inventory(binding.address, `${origin}/inputs/${j}`);
      } catch (error) { valid = false; item.reasons.push(errorEvidence(error)?.code ?? 'unresolved_input'); }
    }
    // Match the native source selection: summary SF is a prerequisite only
    // when the final row does not supply finite occupied SF (RFC0092 §4b).
    if (declaration.identity === 'final_occupancy_rate') {
      const schedule = inputs.get('schedule');
      if (schedule && record(schedule.value)) {
        const rows = schedule.value.schedule;
        const final = Array.isArray(rows) ? rows[rows.length - 1] : undefined;
        if ((!record(final) || !finite(final.occupied_sf)) && record(schedule.value.stabilized_summary) && finite(schedule.value.stabilized_summary.occupied_sf)) {
          const address = { ...schedule.address, pointer: '/stabilized_summary/occupied_sf' };
          const r = resolver.resolve(address); inputs.set('native_occupied_summary', r); inventory(address, `${origin}/native_prerequisite`);
        }
      }
    }
    if (valid && record(applicability) && applicability.applicable === false) {
      exclusions.push({ origin, reason: String(applicability.reason) });
      item.bound = pending.some(p => p.item === item && !p.excluded);
      pending.push({ item, raw: declaration, rel: declaration as unknown as ProFormaRelationship, inputs, valid, origins: [origin], excluded: true });
      // An excluded absent statement is a declaration finding, not a numeric claim.
      if (!item.resolved && item.origins.length === 1) items.delete(JSON.stringify(['declaration', origin]));
      return;
    }
    const rel = valid ? declaration as unknown as ProFormaRelationship : undefined;
    pending.push({ item, raw: declaration, ...(rel ? { rel } : {}), inputs, valid, origins: [origin] });
  });
  // An external target introduced only by excluded relationships adds no
  // assertion. Independently inventoried rows and protected homes stay visible.
  for (const [key, item] of items) {
    if (item.resolved && protectedHome(item.resolved, parsed.frontmatter.asset_class)) continue;
    if (item.origins.every(origin => pending.some(p => p.item === item && p.excluded && p.origins.includes(origin)))) items.delete(key);
  }
  // Physical grouping precedes context identity and all duplicate elimination.
  for (const p of pending) {
    const target = p.item.resolved;
    if (!target || !p.rel || p.excluded) continue;
    const selector = p.rel.selectors ?? {};
    const loan = p.rel.identity === 'ltv' ? p.inputs.get('loan') : undefined;
    if (loan) {
      const ref = JSON.stringify([loan.target.block_address_kind, loan.target.block_address, loan.address.section, loan.address.variant]);
      if (target.target.loan_ref !== null && target.target.loan_ref !== ref) p.item.reasons.push('ambiguous_context');
      else target.target.loan_ref = ref;
    }
    if (p.rel.identity === 'net_cash_flow' && typeof selector.period === 'string') {
      const selected = p.inputs.get('schedule');
      const rows = selected && record(selected.value) && Array.isArray(selected.value.schedule) ? selected.value.schedule : [];
      if (rows.filter(row => record(row) && row.period === selector.period).length === 1 && target.target.period_key === null) target.target.period_key = selector.period;
    }
    if (selector.period !== undefined && selector.period !== target.target.period_key) p.item.reasons.push('period_context_mismatch');
    target.key = JSON.stringify([target.target.block_address_kind, target.target.block_address, target.address.section, target.address.variant,
      target.parts, target.target.period_key, target.target.loan_ref]);
  }
  const report: ProFormaReport = { status: 'completed', profile: 'pro-forma', level: 'L1',
    selection: { operation: source ? 'source' : 'model', claim: claimResolved.target },
    assertions: [], relationships: [], inputs: [], input_count: 0,
    coverage: { total: 0, by_verdict: { verified: 0, failed: 0, unverifiable: 0 }, by_row_family: {} },
    gaps, exclusions, profile_claim_findings: findings, validation: validateUWFile(input).issues, exit_code: 0 };
  const assertionsByPhysical = new Map<string, ProFormaAssertion>();
  const orderedItems = [...items.values()].sort((a, b) => {
    if (!a.resolved || !b.resolved) return a.resolved ? -1 : b.resolved ? 1 : 0;
    if (source) {
      const x = resolver.sourcePosition(a.resolved);
      const y = resolver.sourcePosition(b.resolved);
      const position = x[0] - y[0] || x[1] - y[1];
      if (position) return position;
    }
    return compareProFormaTargets(a.resolved.target, b.resolved.target, a.resolved.parts, b.resolved.parts);
  });
  for (const item of orderedItems) {
    const computed = item.bound || (item.resolved ? protectedHome(item.resolved, parsed.frontmatter.asset_class) : false);
    const inputKind = item.kinds.find(k => k === 'input' || k === 'assumption');
    const family = familyOf(item.families);
    if (item.families.some(f => !(PRO_FORMA_FAMILIES as readonly string[]).includes(f))) addFinding('unrecognized_family', 'unrecognized_family', item.origins, 'indeterminate');
    // Resolution absence does not turn a branch-2 input into an assertion.
    // Preserve malformed address/declaration handling and computed precedence.
    const inputOnlyReasons = item.reasons.every(reason => reason === 'CALC-RESOLVE-001' || reason === 'CALC-RESOLVE-002');
    if (!computed && inputKind && inputOnlyReasons && new Set(item.kinds).size === 1 && new Set(item.families).size <= 1) {
      report.inputs.push({ address: item.address, target: item.resolved?.target ?? null, origins: item.origins,
        row_family: family, reason: inputKind as 'input' | 'assumption' });
      continue;
    }
    if (new Set(item.families).size > 1) item.reasons.push('ambiguous_family');
    const assertion: ProFormaAssertion = { key: item.resolved?.key ?? JSON.stringify(['declaration', item.origins[0]]),
      target: item.resolved?.target ?? null, address: item.address, origins: item.origins,
      row_family: family, stated: finite(item.resolved?.value) ? item.resolved.value : null,
      state: 'unverifiable', reasons: [...new Set(item.reasons)], relationships: [] };
    report.assertions.push(assertion);
    if (item.resolved) assertionsByPhysical.set(item.resolved.physical_key, assertion);
  }
  // Full canonical semantic content includes every unknown field; only valid
  // identical relationships coalesce. Invalid declarations stay visible.
  const seen = new Map<string, number>();
  const coarse = new Map<string, Array<{ semantic: string; assertion: ProFormaAssertion }>>();
  const ids = new Map<string, Array<{ semantic: string; assertion: ProFormaAssertion }>>();
  for (const p of pending) {
    const assertion = p.item.resolved ? assertionsByPhysical.get(p.item.resolved.physical_key) : report.assertions.find(a => a.origins === p.item.origins);
    if (!assertion) continue;
    const effective = effectiveConventions(recordChoices, claim.conventions, p.rel?.conventions);
    const target = p.item.resolved;
    const home = target && coverageHome(target);
    let selector: unknown = null;
    if (target && home && effective && !p.excluded) {
      const dscr = home.selector === 'dscr_debt_service';
      const income = home.id.slice(-3);
      try { selector = resolver.resolve({ ...target.address, pointer: pointerOf(home.sibling) }).value; }
      catch (error) { if (!(error instanceof CalcError)) throw error; }
      if (!conventionChoice(dscr ? 'dscr_debt_service' : 'debt_yield_balance', selector)) {
        assertion.reasons.push('unsupported_or_missing_convention');
        selector = null;
      }
      const pair = effective.debt_yield_basis;
      const mismatch = dscr
        ? (effective.dscr_basis !== undefined && effective.dscr_basis !== income) ||
          (selector !== null && effective.dscr_debt_service !== undefined && effective.dscr_debt_service !== selector)
        : record(pair) && (pair.income !== income || (selector !== null && pair.balance !== selector));
      if (mismatch || (recordChoices?.reserves_placement !== undefined &&
          effective.reserves_placement !== recordChoices.reserves_placement)) assertion.reasons.push('relationship_collision');
    }
    if (target?.address.section === 'dcf' && target.address.pointer === '/exit_analysis/exit_value_gross' &&
        effective && !p.excluded && recordChoices?.exit_noi_basis !== undefined &&
        effective.exit_noi_basis !== recordChoices.exit_noi_basis) assertion.reasons.push('relationship_collision');
    const sem = canonicalize({ declaration: p.raw, statement_selector: selector, target: p.item.resolved?.target ?? null,
      effective_conventions: effective,
      bindings: [...p.inputs].map(([role, r]) => [role, r.target]),
      precision: p.item.resolved ? resolver.precision(p.item.resolved, options.numericTokens) ?? null : null });
    const duplicateKey = assertion.key + sem;
    if (effective && p.valid && seen.has(duplicateKey)) {
      report.relationships[seen.get(duplicateKey)!]!.origins.push(...p.origins); continue;
    }
    const declaredId = record(p.raw) && typeof p.raw.id === 'string' ? p.raw.id : undefined;
    if (declaredId !== undefined) {
      const entries = ids.get(declaredId) ?? [];
      if (entries.some(x => x.semantic !== sem)) { assertion.reasons.push('relationship_collision'); for (const e of entries) e.assertion.reasons.push('relationship_collision'); }
      entries.push({ semantic: sem, assertion }); ids.set(declaredId, entries);
    }
    const coarseKey = `${assertion.key}:${String(record(p.raw) ? p.raw.identity : '')}:${String(record(p.raw) ? p.raw.procedure_version : '')}`;
    const variants = coarse.get(coarseKey) ?? [];
    if (variants.some(v => v.semantic !== sem)) {
      assertion.reasons.push('relationship_collision');
      for (const variant of variants) variant.assertion.reasons.push('relationship_collision');
    }
    variants.push({ semantic: sem, assertion }); coarse.set(coarseKey, variants);
    if (p.excluded) continue;
    let outcome = !p.valid || !p.rel ? unavailableIdentity('invalid_relationship')
      : claim.convention_registry !== PRO_FORMA_REGISTRY ? unavailableIdentity('unsupported_registry')
      : !effective ? unavailableIdentity('unsupported_convention')
      : !p.item.resolved ? unavailableIdentity('unresolved_target')
      : undefined;
    if (!outcome && p.rel && p.item.resolved) {
      try { outcome = evaluateProFormaIdentity(p.rel, p.item.resolved, p.inputs,
        effective!, parsed, resolver.precision(p.item.resolved, options.numericTokens)); }
      catch (error) {
        const evidence = errorEvidence(error); if (!evidence) throw error;
        outcome = unavailableIdentity(evidence.code, [evidence]);
      }
    }
    const dependencies = [...new Set([...p.inputs.values()].map(r => assertionsByPhysical.get(r.physical_key)?.key).filter((k): k is string => !!k))];
    const index = report.relationships.length;
    report.relationships.push({ assertion_key: assertion.key, identity: record(p.raw) ? String(p.raw.identity) : '',
      origins: p.origins, declaration: p.raw, state: outcome!.state, local_state: outcome!.state,
      ...(outcome!.reason ? { reason: outcome!.reason } : {}), computed: outcome!.computed,
      findings: outcome!.findings, dependencies });
    assertion.relationships.push(index);
    if (effective && p.valid) seen.set(duplicateKey, index);
  }
  const terminal = (a: ProFormaAssertion) => {
    const relationships = a.relationships.map(i => report.relationships[i]!);
    if (relationships.some(r => r.state === 'failed')) return 'failed' as const;
    if (a.reasons.length || !relationships.length || relationships.some(r => r.state === 'unverifiable')) return 'unverifiable' as const;
    return 'verified' as const;
  };
  for (const a of report.assertions) a.state = terminal(a);
  // Start dependency closure from established local states; a cycle with no
  // independently available prerequisite can never manufacture verification.
  const byKey = new Map(report.assertions.map(a => [a.key, a]));
  for (const r of report.relationships) if (r.dependencies.length && r.state === 'verified') r.state = 'unverifiable';
  for (const a of report.assertions) a.state = terminal(a);
  for (let pass = 0; pass <= report.assertions.length; pass++) {
    let changed = false;
    for (const a of report.assertions) {
      for (const i of a.relationships) {
        const r = report.relationships[i]!;
        const ready = r.dependencies.every(k => byKey.get(k)?.state === 'verified');
        const state = r.local_state === 'verified' && !ready ? 'unverifiable' : r.local_state;
        if (state !== r.state) { r.state = state; changed = true; }
        if (r.local_state === 'verified') { if (state === 'unverifiable') r.reason = 'blocked_dependency'; else delete r.reason; }
      }
      const next = terminal(a); if (a.state !== next) { a.state = next; changed = true; }
    }
    if (!changed) break;
  }
  for (const a of report.assertions) {
    if (!a.relationships.length) a.reasons.push('relationship_not_claimed');
    a.reasons = [...new Set(a.reasons)];
    report.coverage.total++; report.coverage.by_verdict[a.state]++;
    report.coverage.by_row_family[a.row_family] ??= { total: 0, verified: 0, failed: 0, unverifiable: 0 };
    const counts = report.coverage.by_row_family[a.row_family]!;
    counts.total++; counts[a.state]++;
  }
  if (claim.ledger !== undefined) assessLedger(claim.ledger, resolver.resolve, report);
  report.input_count = report.inputs.length;
  report.exit_code = report.validation.some(v => v.severity === 'error') || findings.some(f => f.severity === 'error') ||
    report.coverage.by_verdict.failed > 0 || report.coverage.by_verdict.unverifiable > 0 || gaps.some(g => g.required) ? 1 : 0;
  return report;
}
function assessLedger(ledger: ProFormaLedger, resolve: (address: unknown) => ResolvedProFormaAddress, report: ProFormaReport): void {
  if (!record(ledger) || !allowedKeys(ledger, ['universe', 'bindings', 'exclusions']) || !Array.isArray(ledger.universe) ||
    !Array.isArray(ledger.bindings) || !Array.isArray(ledger.exclusions)) {
    report.profile_claim_findings.push({ code: 'invalid_ledger', severity: 'error', reason: 'invalid_ledger', origins: ['/pro_forma/ledger'] }); return;
  }
  const keyOf = (address: unknown): string | null => { try { return resolve(address).physical_key; } catch { return null; } };
  const members = ledger.universe.map((u, i) => ({ raw: u, key: record(u) ? keyOf(u.event) : null, origin: `/pro_forma/ledger/universe/${i}` }));
  const bindings = ledger.bindings.map((b, i) => ({ raw: b, key: record(b) ? keyOf(b.event) : null, origin: `/pro_forma/ledger/bindings/${i}` }));
  for (const binding of bindings) {
    if (!record(binding.raw) || !allowedKeys(binding.raw, ['event', 'role', 'target']) || typeof binding.raw.role !== 'string' ||
      binding.key === null || !members.some(m => m.key === binding.key)) {
      report.profile_claim_findings.push({ code: 'out_of_universe_binding', severity: 'error', reason: 'out_of_universe_binding', origins: [binding.origin] });
    }
  }
  const emitted = new Set<string>();
  for (const member of members) {
    const u = member.raw;
    const valid = record(u) && allowedKeys(u, ['event', 'role', 'required']) && addressShape(u.event) && typeof u.role === 'string' && typeof u.required === 'boolean';
    if (!valid) { report.profile_claim_findings.push({ code: 'invalid_ledger_member', severity: 'error', reason: 'invalid_ledger_member', origins: [member.origin] }); continue; }
    const key = JSON.stringify([member.key, u.role]);
    if (emitted.has(key)) continue; emitted.add(key);
    const matching = bindings.filter(b => b.key !== null && b.key === member.key);
    const semantics = new Set(matching.map(b => canonicalize({ event: b.key, role: b.raw.role ?? null,
      target: b.raw.target === undefined ? null : keyOf(b.raw.target), unknown: Object.entries(b.raw).filter(([k]) => !['event', 'role', 'target'].includes(k)) })));
    // RFC0128: canonical event membership is independent of the declared role.
    const roleConflict = matching.some(b => typeof b.raw.role === 'string' &&
      !members.some(m => m.key === member.key && record(m.raw) && m.raw.role === b.raw.role));
    const excluded = ledger.exclusions.filter(e => record(e) && keyOf(e.event) === member.key && e.role === u.role);
    const conflictingUniverse = members.some(m => m !== member && m.key === member.key &&
      (!record(m.raw) || m.raw.role !== u.role || m.raw.required !== u.required));
    const admitted = matching.length > 0 && matching.every(b => b.raw.role === u.role && allowedKeys(b.raw as unknown as Record<string, unknown>, ['event', 'role', 'target']) &&
      (b.raw.target === undefined || keyOf(b.raw.target) !== null)) && semantics.size === 1 && !conflictingUniverse;
    if (!admitted || (u.required && excluded.length > 0)) {
      report.gaps.push({ event: u.event, role: u.role, required: u.required,
        reason: member.key === null ? 'unresolved_member' : roleConflict ? 'role_conflict' : conflictingUniverse || semantics.size > 1 ? 'conflicting_membership'
          : excluded.length > 0 && u.required ? 'required_member_excluded' : matching.length ? 'invalid_binding' : 'unbound_member',
        origins: members.filter(m => m.key === member.key && record(m.raw) && m.raw.role === u.role).map(m => m.origin).concat(matching.map(b => b.origin)) });
    }
  }
  ledger.exclusions.forEach((e, i) => {
    const origin = `/pro_forma/ledger/exclusions/${i}`;
    if (!record(e) || !allowedKeys(e, ['event', 'role', 'reason']) || !addressShape(e.event) || typeof e.role !== 'string' ||
      typeof e.reason !== 'string' || !e.reason.length) {
      report.profile_claim_findings.push({ code: 'invalid_exclusion', severity: 'error', reason: 'invalid_exclusion', origins: [origin] }); return;
    }
    report.exclusions.push({ origin, reason: e.reason });
  });
}

