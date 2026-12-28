// Laws that need no second host. Each one says what must hold for any
// document; a violation is a finding even when both hosts agree with each other.
//
//   written-form    writing a parsed record and reading it back is stable, and keeps the verdict
//   representations UWX to JSON, XML and CSV and back keeps the record and the verdict
//   edit-then-verify an edit that restates what is there moves no verdict and no other byte
//   excel-evaluator every pack calculation gives the same outcome as its emitted Excel formula
//   wrong-figure    a verified stated figure, changed in its last place, is no longer verified (both hosts)
//
// The law "an unrelated change moves no verdict" runs inside the main loop of hunt.mjs.
import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import * as core from '../../packages/uwmd-core/dist/index.js';
import { bumpAtPlace, bumpLastPlace, generateDocument } from './generate.mjs';
import { ROOT } from './hosts.mjs';
import { member, num } from './jsontree.mjs';
import { cloneDocument, documentBytes, sectionOf } from './model.mjs';

const PACKS = { multifamily: 'MULTIFAMILY_PACK', office: 'OFFICE_PACK', retail: 'RETAIL_PACK', industrial: 'INDUSTRIAL_PACK',
  self_storage: 'SELF_STORAGE_PACK', hospitality: 'HOSPITALITY_PACK', mixed_use: 'MIXED_USE_PACK', senior_housing: 'SENIOR_HOUSING_PACK',
  student_housing: 'STUDENT_HOUSING_PACK', land: 'LAND_PACK', data_center: 'DATA_CENTER_PACK', manufactured_housing: 'MANUFACTURED_HOUSING_PACK' };

const typed = (error) => error instanceof Error && (typeof error.code === 'string' || /^UW|Error$/.test(error.constructor.name) && error.constructor !== Error && error.constructor !== TypeError && error.constructor !== RangeError);

/** What a verdict is, without narrative: validity, arithmetic, every check and every finding. */
function verdict(record) {
  const report = core.assessRecord(record, {});
  const rows = (list) => list.map((item) => JSON.stringify(item)).sort();
  return JSON.stringify({ valid: report.valid, arithmetic: report.arithmetic,
    checks: rows(report.checks.map((check) => [check.path, check.check, check.state, check.period ?? null, check.computed ?? null, check.stated ?? null, check.diagnostics.map((d) => d.code).sort()])),
    diagnostics: rows(report.diagnostics.map((d) => [d.code, d.path, d.severity])), flags: rows(report.flags.map((f) => [f.code, f.path, f.band])) });
}

const laws = {
  'written-form'(_doc, text) {
    const first = core.stringifyUWX(core.toUWEnvelope(core.parseUWFile(text)));
    const reparsed = core.parseUWFile(first);
    const second = core.stringifyUWX(core.toUWEnvelope(reparsed));
    if (first !== second) return 'writing the written form again changes its bytes';
    if (!core.areEnvelopesEquivalent(core.toUWEnvelope(core.parseUWFile(text)), core.toUWEnvelope(reparsed))) return 'the written form is not the same record';
    if (verdict(text) !== verdict(first)) return 'the written form has another verdict';
    return null;
  },
  async representations(_doc, text) {
    const parsed = core.parseUWFile(text);
    const envelope = core.toUWEnvelope(parsed);
    const before = verdict(parsed);
    for (const id of ['uw-json', 'uw-xml', 'uw-csv-bundle']) {
      const codec = core.CORE_CODEC_REGISTRY.get(id);
      const back = await codec.decode(await codec.encode(envelope));
      if (!core.areEnvelopesEquivalent(envelope, back)) return `${id}: the record does not come back the same`;
      if (verdict(core.fromUWEnvelope(back)) !== before) return `${id}: the verdict does not come back the same`;
    }
    return null;
  },
  'edit-then-verify'(_doc, text) {
    const parsed = core.parseUWFile(text);
    if (core.assessRecord(parsed, {}).valid !== true) return undefined;
    const before = verdict(text);
    const context = { actor: 'analyst', source: 'manual' };
    if (typeof parsed.frontmatter.recommendation === 'string') {
      const result = core.applyEdit(text, parsed, { kind: 'frontmatter_set', path: 'recommendation', value: parsed.frontmatter.recommendation }, context);
      if (!result.ok) return `restating recommendation is refused: ${result.error?.code}`;
      const body = (source) => source.slice(source.indexOf('\n---', 3));
      if (body(result.content) !== body(text)) return 'a front matter edit changed bytes after the front matter';
      if (verdict(result.content) !== before) return 'restating recommendation moved the verdict';
    }
    const section = Object.keys(parsed.sections).find((id) => parsed.sections[id]?.content && !parsed.sections[id].annotation?.variant && id !== 'pipeline_log');
    if (!section) return null;
    const { _meta: _unused, ...content } = parsed.sections[section].content;
    const result = core.applyEdit(text, parsed, { kind: 'section_supersede', section_id: section, content, meta: {} }, context);
    if (!result.ok) return typeof result.error?.code === 'string' ? undefined : 'restating a section fails without a code';
    // The editor stamps `last_modified`; every other byte before the block must stay.
    const masked = (source) => source.replace(/^last_modified:[^\r\n]*/m, 'last_modified:');
    const before_block = masked(text).lastIndexOf('\n', masked(text).indexOf(`uw:section=${section}`));
    if (masked(result.content).slice(0, before_block) !== masked(text).slice(0, before_block)) return `restating ${section} changed bytes before the block`;
    if (verdict(result.content) !== before) return `restating ${section} moved the verdict`;
    return null;
  },
};

// Excel and evaluator: the emitted formula of every pack calculation, read with a
// spreadsheet's rules, gives what the evaluator gives for the same inputs.
let excel;
function inputPaths(expr, out = []) {
  if (expr.kind === 'path') { const path = [expr.head, ...expr.segments].join('.'); if (!out.includes(path)) out.push(path); }
  else if (expr.kind === 'ident') { if (!out.includes(expr.name)) out.push(expr.name); }
  else if (expr.kind === 'unary') inputPaths(expr.operand, out);
  else if (expr.kind === 'binary') { inputPaths(expr.left, out); inputPaths(expr.right, out); }
  else if (expr.kind === 'cond') { inputPaths(expr.test, out); inputPaths(expr.consequent, out); inputPaths(expr.else, out); }
  else if (expr.kind === 'call') for (const arg of expr.args) inputPaths(arg, out);
  return out;
}
laws['excel-evaluator'] = (_doc, text) => {
  if (!excel) return undefined;
  const parsed = core.parseUWFile(text);
  const pack = core[PACKS[parsed.frontmatter.asset_class]];
  if (!pack) return undefined;
  const context = { parsed, prior_results: {}, locale: 'en-US' };
  const scalar = (value) => typeof value === 'number' || typeof value === 'string' || typeof value === 'boolean' ? value : null;
  for (const decl of pack.calculations ?? []) {
    const paths = inputPaths(core.parseExpression(decl.formula));
    const names = new Map(paths.map((path) => [path, path.replace(/[^A-Za-z0-9_]/g, '_')]));
    const overrides = {};
    const cells = {};
    for (const path of paths) {
      let value;
      try { value = scalar(core.evaluate(core.parseExpression(path), context)); } catch { value = null; }
      overrides[path] = value;
      cells[names.get(path)] = value;
    }
    const engine = core.evaluateCalc(decl, { ...context, overrides });
    const sheet = excel.evaluateExcelFormula(core.emitCalcExcelFormula(decl, { namedRanges: names }), cells);
    const same = !engine.ok ? excel.isXlError(sheet) : engine.value === null ? sheet?.error === '#N/A' : Object.is(sheet, engine.value);
    if (!same) return `${decl.id}: evaluator ${engine.ok ? JSON.stringify(engine.value) : `refuses ${engine.error?.code}`}, formula ${JSON.stringify(sheet)}`;
  }
  return null;
};

// ── A wrong figure is never verified ─────────────────────────────────────────

function locate(model, path) {
  const tokens = path.split(/\.|\[(\d+)\]/).filter((token) => token !== undefined && token !== '');
  if (tokens[0] === 'quick_metrics') {
    const start = model.fm.indexOf('quick_metrics:');
    for (let line = start + 1; start >= 0 && line < model.fm.length && /^\s/.test(model.fm[line]); line++) {
      const match = /^(\s+)([\w]+)(:\s*)(-?\d+(?:\.\d+)?)\s*$/.exec(model.fm[line]);
      if (match && match[2] === tokens[1]) return { raw: match[4], set: (raw) => { model.fm[line] = `${match[1]}${match[2]}${match[3]}${raw}`; } };
    }
    return null;
  }
  const block = model.body.find((item) => item.kind === 'block' && sectionOf(item) === tokens[0] && !/\b(variant|superseded)=/.test(item.info));
  let node = block?.tree;
  let parent = null;
  let at = null;
  for (const token of tokens.slice(1)) {
    if (!node) return null;
    parent = node;
    if (node.t === 'a') { at = Number(token); node = node.e[at]; }
    else { at = node.e.findIndex((entry) => entry[0] === token); node = member(node, token); }
  }
  if (!node || node.t !== 'n' || !/^-?\d+(\.\d+)?$/.test(node.raw)) return null;
  return { raw: node.raw, set: (raw) => { if (parent.t === 'a') parent.e[at] = num(raw); else parent.e[at] = [parent.e[at][0], num(raw)]; } };
}

async function wrongFigure(doc, pool, baseline) {
  const subjects = [];
  const metrics = (answer, host) => answer[host]['verify-metrics']?.out?.evidence ?? [];
  const sizing = (answer, host) => answer[host]['verify-capital-stack']?.out?.verification?.sizing ?? [];
  // A stated figure is compared at the coarser of its own places and the metric's; a
  // change below that place is not a wrong figure, so the change is one unit of that place.
  for (const entry of metrics(baseline, 'ts')) {
    if (entry.state !== 'verified') continue;
    const find = (answer, host) => metrics(answer, host).find((e) => e.path === entry.path);
    subjects.push({ path: entry.path, place: Math.min(entry.stated_decimals ?? 0, entry.comparison_decimals ?? entry.stated_decimals ?? 0), record: true,
      computed: (answer, host) => find(answer, host)?.computed, verified: (answer, host) => find(answer, host)?.state === 'verified' });
  }
  sizing(baseline, 'ts').forEach((entry, index) => {
    const find = (answer, host) => sizing(answer, host).find((e) => e.id === entry.id);
    if (entry.agrees === true) subjects.push({ path: `capital_stack.sizing[${index}].value`, place: null, record: false,
      computed: (answer, host) => find(answer, host)?.recomputed, verified: (answer, host) => find(answer, host)?.agrees === true });
  });
  let checked = 0;
  const violations = [];
  for (const subject of subjects) {
    for (const units of [1, -1, 10]) {
      const model = cloneDocument(doc.model);
      const figure = locate(model, subject.path);
      if (!figure) continue;
      const wrong = subject.place === null ? bumpLastPlace(figure.raw, units) : bumpAtPlace(figure.raw, units, subject.place);
      if (wrong === null) continue;
      figure.set(wrong);
      const bytes = documentBytes(model);
      const answer = await pool.verify(bytes, { commands: ['verify-metrics', 'verify-capital-stack', 'assess'] });
      // A figure that is its own input moves what is computed from it; that is a new fact, not a wrong figure.
      if (subject.computed(answer, 'ts') !== subject.computed(baseline, 'ts')) continue;
      checked++;
      for (const host of ['ts', 'py'])
        if (subject.verified(answer, host)) violations.push({ what: `[${host}] ${subject.path} stated ${wrong} instead of ${figure.raw} is still verified`, bytes });
      // The record-level verdict covers dictionary metrics (Protocol §III.6); it must not stay verified either.
      if (subject.record && answer.ts.assess?.out?.arithmetic === 'verified')
        violations.push({ what: `[ts] record arithmetic is verified with ${subject.path} stated ${wrong} instead of ${figure.raw}`, bytes });
    }
  }
  return { checked, violations };
}

export async function runLaws({ templates, pool, seed, budgetSeconds }) {
  try { excel = await import(pathToFileURL(join(ROOT, 'test/excel-formula.mts')).href); } catch { excel = null; }
  const results = Object.fromEntries([...Object.keys(laws), 'wrong-figure'].map((name) => [name, { name, checked: 0, skipped: 0, violations: [] }]));
  const record = (name, doc, what, bytes) => {
    const entry = results[name];
    entry.violations.push({ what, seed: doc.seed, index: doc.index, changes: [...doc.transforms, ...doc.mutations].map((change) => change.note), bytes });
  };
  const deadline = performance.now() + budgetSeconds * 1000;

  // Wrong figures first: every template, then documents changed without moving a verdict.
  for (let index = -templates.length; performance.now() < deadline - budgetSeconds * 500; index++) {
    const doc = index < 0
      ? { seed, index, transforms: [], mutations: [], model: templates[index + templates.length].model, bytes: documentBytes(templates[index + templates.length].model) }
      : generateDocument(templates, seed + 7919, index, { mutantShare: 0 });
    const baseline = await pool.verify(doc.bytes, { commands: ['verify-metrics', 'verify-capital-stack'] });
    const outcome = await wrongFigure(doc, pool, baseline);
    results['wrong-figure'].checked += outcome.checked;
    for (const violation of outcome.violations) record('wrong-figure', doc, violation.what, violation.bytes);
  }

  for (let index = 0; performance.now() < deadline; index++) {
    const doc = generateDocument(templates, seed + 104729, index, { mutantShare: 0.5 });
    const text = doc.bytes.toString('utf8');
    for (const name of Object.keys(laws)) {
      let outcome;
      try { outcome = await laws[name](doc, text); }
      // A typed refusal (the record cannot be read, written or carried) is not a broken law.
      catch (error) { outcome = typed(error) ? undefined : `${error?.constructor?.name ?? 'Error'}: ${String(error?.message ?? error).slice(0, 160)}`; }
      if (outcome === undefined) results[name].skipped++;
      else { results[name].checked++; if (outcome !== null) record(name, doc, outcome, doc.bytes); }
    }
  }
  if (!excel) results['excel-evaluator'].note = 'not run: this Node cannot load test/excel-formula.mts';
  return Object.values(results);
}
