#!/usr/bin/env node
import { verifyProForma } from '../packages/uwmd-verify/dist/index.js';
import assert from 'node:assert/strict';
import { verifyDocumentSignature } from '../packages/uwmd-verify/dist/index.js';
import { verifyReserveDrawBindings } from '../packages/uwmd-verify/dist/reserve-draw-bindings.js';
import { verifyReserveAccounts } from '../packages/uwmd-core/dist/index.js';
import { verifyReplacementFundingBindings } from '../packages/uwmd-core/dist/index.js';
// Conformance runner — exercises every fixture against the @uwmd/core
// reference library and reports pass/fail per scenario.
//
// Usage:
//   node scripts/run-conformance.mjs [--tier=reader|verifier] [--profile=module,...]
//     [--starter-products] [--suite=metrics,...] [--update] [--json]
//
//   Default: all indexed standard and starter-product cases, reported separately.
//   --tier      reader, or verifier (includes Reader); any other value is a usage error.
//   --profile   Optional verification profiles; never inferred from a tier.
//   --suite     Existing fixture families, independent of their directory names.
//   --starter-products  Select non-normative product checks.
//   --update     Regenerate expected/* files from current library output.
//                Use carefully — this overwrites the baseline.
//   --json       Emit machine-readable JSON summary to stdout.
//
// Exit codes: 0 = all passed, 1 = at least one failure.

import { index, key, suiteFamily, selection, selectedGroups, assertCoverage, assertDispatch, publicOwner } from './conformance-targets.mjs';
import { mapLimit, processLimit, runProcess } from './pool.mjs';
import { isDeepStrictEqual } from 'node:util';
import { verifyExamples } from '../conformance/metrics/verifier.mjs';
import { controls as metricControls } from '../conformance/metrics/controls.mjs';
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync, mkdirSync } from 'node:fs';
import { resolve, join, basename, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';

import {
  parseUWFile,
  blockPayload,
  applyEdit,
  applyEditAsync,
  getSection,
  evaluateCalc,
  getPackForAssetClass,
  evaluateSensitivity,
  evaluateStochastic,
  render,
  validateUWFile,
  verifyChain,
  verifyProvenance,
  extractDependencyGraph,
  rankGaps,
  buildContext,
  parseUWLite,
  detectUWSourceRepresentation,
  canonicalizeUWLiteFinancial,
  renderCanonicalUWLite,
  compileUWLite,
  projectUWEnvelopeToLite,
  stringifyUWX,
  issueReceipt,
  verifyReceipt,
  assertUWReceipt,
  loadModuleManifest,
  loadModuleManifestAsync,
  createModuleRegistry,
  evaluateModuleCalculations,
  validateAgainstModules,
  resolveAssetClass,
  verifyModuleSignature,
  validateUWDealPackageManifest,
  encodeUWDealPackageZip,
  decodeUWDealPackageZip,
  verifyUWDealPackage,
  projectUWDealPackageContext,
  validateUWDealPackageContext,
  projectPackageLinksToEntityEdges,
  sha256BytesHex,
  validateLeaseAbstract,
  parseMarketDataDocument,
  createDocumentMarketData,
  selectCurrentMarketData,
  promoteMarketObservation,
  resolveValue,
  parseUWPart,
  resolveComposition,
  resolveComposite,
  selectInheritedAssumption,
  verifyRollup,
  verifyCapitalStack,
  verifyLeaseUpSchedule,
  assemblePropertyCashFlows,
  PropertyCashFlowAssemblyError,
  projectLeaseUpCashFlows,
  LeaseUpCashFlowProjectionError,
  leaseUpContext,
  MULTIFAMILY_PACK,
  toUWEnvelope,
  canonicalizeUWEnvelope,
  computeEnvelopeDigest,
  SIZE_INTENSIVES,
  SUPPORTED_LOCALES,
  getSizeIntensive,
  resolveDealSize,
  renderReportHtml,
  verifyCashFlowSeries,
  evaluateCashFlowMetrics,
  validatePortfolioProfile,
  uninterpretedPortfolioTypes,
  getPortfolioRelationships,
  entityEdgesToPortfolioEdges,
  verifyWaterfall,
  parseCalculationContext,
} from '../packages/uwmd-core/dist/index.js';

const __dirname = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(__dirname, '..');
const CONFORMANCE_DIR = join(ROOT, 'conformance');

// ─── CLI args ─────────────────────────────────────────────────────────────────

const args = process.argv.slice(2);
const flag = (name) => args.some((a) => a === `--${name}` || a.startsWith(`--${name}=`));
let selected;
try { selected = selection(args); }
catch (error) { console.error(error.message); process.exit(2); }
const selectedIds = new Set(selected.map(c => key(c.suite, c.scenario)));
const observed = [];
const UPDATE = flag('update');
if (UPDATE && selected.some(c => c.suite === 'vectors')) {
  console.error('Refusing --update: arithmetic vectors are independently reviewed. Select a different suite.');
  process.exit(2);
}
const JSON_OUT = flag('json');

// ─── Result accumulator ───────────────────────────────────────────────────────

const results = []; // { tier, scenario, status: 'pass'|'fail'|'updated', message?: string }

function record(suite, scenario, status, message) {
  const id = key(suite, scenario);
  const owner = index.get(id);
  if (!owner) throw new Error(`Unclassified corpus result: ${id}`);
  observed.push({ suite, scenario });
  if (!selectedIds.has(id)) return;
  const result = { ...publicOwner(owner.target), suite, scenario, status, ...(message ? { message } : {}) };
  results.push(result);
  if (!JSON_OUT) {
    const tag = status === 'pass' ? 'PASS' : status === 'updated' ? 'UPDT' : 'FAIL';
    console.log(`[${tag}] ${owner.target}/${suite}/${scenario}${message ? ` — ${message}` : ''}`);
  }
}

// ─── Canonical projection of ParsedUWFile for diffing ────────────────────────

function canonicalParsed(parsed) {
  return {
    frontmatter: parsed.frontmatter,
    sections: Object.fromEntries(
      Object.entries(parsed.sections).map(([id, entry]) => {
        if (isMultiVariant(entry)) {
          return [id, Object.fromEntries(
            Object.entries(entry).map(([v, b]) => [v, projectBlock(b)])
          )];
        }
        return [id, projectBlock(entry)];
      })
    ),
    // Baselines must not demand prose entries (§II.6a.6) — emitted empty here
    // so `--update` writes the minimum; the reference CLI may still emit more.
    prose: {},
    pipeline_log: parsed.pipeline_log.map((b) => b.content),
    custom_calculations: parsed.custom_calculations.map(projectBlock),
    custom_scenarios: parsed.custom_scenarios.map(projectBlock),
    extensions: Object.fromEntries(
      Object.entries(parsed.extensions).map(([id, entry]) => [id, entry.mode === 'single'
        ? {mode:'single',block:projectBlock(entry.block)}
        : {mode:'variants',blocks:entry.blocks.map(({variant,block})=>({variant,block:projectBlock(block)}))}])
    ),
    superseded: Object.fromEntries(
      Object.entries(parsed.superseded).map(([id, blocks]) => [id, blocks.map(projectBlock)])
    ),
  };
}

// The **parse conformance projection** (protocol II.6a.6, RFC 0030).
//
// Deliberately smaller than `ParsedUWFile`. What is NOT here, and why:
//
//   annotation           recoverable from `meta` — it is the fence annotation.
//   lineStart / lineEnd  byte offsets into one reader's tokenization.
//   prose (per block)    recoverable from the document.
//
// Those four are artifacts of how @uwmd/core reads a file, not facts about the
// file. Freezing them as a baseline made a TypeScript interface a protocol
// surface: renaming a field became a breaking protocol change, and an adopter
// with a different in-memory model had to mimic ours to pass tier 1.
function projectBlock(b) {
  if (!b) return null;
  return { meta: projectMeta(b), content: projectContent(b) };
}

// `content` is the block content PROPER, never the raw fence object: the
// fence minus `_meta`, `_overrides` and `_notes` (§II.6a.6). A member named
// `content` is ordinary payload (RFC 0081 §3).
function projectContent(b) {
  if (!b.rawJson) return b.content;
  let fence;
  try {
    fence = JSON.parse(b.rawJson);
  } catch {
    return b.content;
  }
  if (!fence || typeof fence !== 'object' || Array.isArray(fence)) return b.content;
  const { _meta, _overrides, _notes, ...rest } = fence;
  return rest;
}

// `_meta` carries only the keys the *document* carried: the parser reads
// `_meta` verbatim, so the projection is the parsed object itself.
function projectMeta(b) {
  return b.meta;
}

function isMultiVariant(entry) {
  if (!entry || typeof entry !== 'object') return false;
  return !('content' in entry) && !('rawJson' in entry);
}

// ─── String normalization for byte-comparison tests ──────────────────────────

function normalize(text) {
  return `${text.replace(/\r\n/g, '\n').replace(/[ \t]+$/gm, '').trimEnd()}\n`;
}

// ─── Validate-only Verifier projections (RFC 0078 Phase 3) ──────────────────
//
// Some mixed checks pin a registered validator or provenance code beside
// starter behavior (a render refusal, an edit refusal). The mixed check stays a
// starter check with every assertion intact; the corpus index adds a separate
// `<scenario> [validate]` Verifier case for the code alone. Its baseline is the
// deduplicated (code, severity) set document `[validate]` baselines use, and the
// source case's required codes must appear in it as well. Where a provenance
// policy is the rule under test, its findings are baselined beside it.
function hasValidateCase(suite, scenario) {
  return index.has(key(suite, `${scenario} [validate]`));
}

// RFC 0109: Format §5.2 findings are deal flags, beside the issues and never in
// them. A baseline names their (code, band) pairs only when there are any, so a
// record without flags keeps its baseline unchanged.
function dealFlagPairs(validation) {
  const flags = validation.deal_flags ?? [];
  if (flags.length === 0) return {};
  const pairs = [...new Map(flags.map((f) => [`${f.code} ${f.band}`, { code: f.code, band: f.band }])).values()]
    .sort((a, b) => a.code.localeCompare(b.code) || a.band.localeCompare(b.band));
  return { deal_flags: pairs };
}

function recordValidationOnly(suite, scenario, baselinePath, parsed, requiredCodes, provenanceIssues, source) {
  const id = `${scenario} [validate]`;
  let validation;
  try {
    validation = validateUWFile(source ?? parsed);
  } catch (e) {
    record(suite, id, 'fail', `validateUWFile threw: ${e.message}`);
    return;
  }
  const pairsOf = (issues) => [...new Map(
    issues.map((i) => [`${i.code} ${i.severity}`, { code: i.code, severity: i.severity }])
  ).values()].sort((a, b) => a.code.localeCompare(b.code) || a.severity.localeCompare(b.severity));
  const issues = pairsOf(validation.issues ?? []);
  const provenance = provenanceIssues ? pairsOf(provenanceIssues) : undefined;
  const seen = [...issues, ...(provenance ?? [])].map((p) => p.code);
  const missing = requiredCodes.filter((code) => !seen.includes(code));
  if (requiredCodes.length === 0 || missing.length) {
    record(suite, id, 'fail', `required ${missing.join(', ') || '(none listed)'} absent: [${seen.join(', ')}]`);
    return;
  }
  // `overall_status` stays the validator's own verdict; provenance findings
  // (§V.3) are reported beside it rather than folded into it.
  const actual = `${JSON.stringify({ overall_status: validation.overall_status, issues, ...dealFlagPairs(validation), ...(provenance ? { provenance } : {}) }, null, 2)}\n`;
  if (UPDATE) {
    writeFileSync(baselinePath, actual);
    record(suite, id, 'updated');
  } else if (!existsSync(baselinePath)) {
    record(suite, id, 'fail', `missing baseline: ${basename(baselinePath)}`);
  } else {
    const expected = normalize(readFileSync(baselinePath, 'utf8'));
    record(suite, id, expected === normalize(actual) ? 'pass' : 'fail',
      expected === normalize(actual) ? requiredCodes.join(', ') : firstDifference(expected, normalize(actual)));
  }
}

// RFC 0072 — warning-only identity, with no stage/financial side effects.
function runScenario() {
  const base = join(CONFORMANCE_DIR, 'scenario');
  for (const entry of readdirSync(base, { withFileTypes: true }).filter(e => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const dir = join(base, entry.name);
    const raw = readFileSync(join(dir, 'deal.uwx.md'), 'utf8');
    const parsed = parseUWFile(raw);
    const before = JSON.stringify(parsed);
    const expected = readCase(dir, 'expected.json');
    const result = validateUWFile(parsed);
    const actual = {
      overall_status: result.overall_status,
      issues: result.issues.map(({ code, severity }) => ({ code, severity })).sort((a, b) => a.code.localeCompare(b.code)),
    };
    const problems = [];
    if (JSON.stringify(actual) !== JSON.stringify(expected)) problems.push(`validation ${JSON.stringify(actual)} != ${JSON.stringify(expected)}`);
    if (result.errors.length) problems.push('identity introduced a validation error');
    if (JSON.stringify(parsed) !== before || parsed.raw !== raw) problems.push('validation changed source bytes');
    const baseline = parseUWFile(raw);
    delete baseline.frontmatter.scenario;
    delete baseline.frontmatter.asset_subtype;
    for (const property of baseline.sections.property ? ('annotation' in baseline.sections.property ? [baseline.sections.property] : Object.values(baseline.sections.property)) : []) {
      // The block object itself: blockPayload is a copy minus reserved members.
      const payload = property.content;
      if (payload && typeof payload === 'object') delete payload.asset_subtype;
    }
    const withoutIdentity = validateUWFile(baseline);
    for (const key of ['errors', 'coverage', 'stage_readiness']) {
      if (JSON.stringify(result[key]) !== JSON.stringify(withoutIdentity[key])) problems.push(`${key} changed with identity`);
    }
    const otherIssues = result.issues.filter(i => !['DQ-07', 'DQ-08', 'DQ-09'].includes(i.code));
    if (JSON.stringify(otherIssues) !== JSON.stringify(withoutIdentity.issues)) problems.push('unrelated findings changed');
    record('scenario', entry.name, problems.length ? 'fail' : 'pass', problems.join('; ') || undefined);
  }
}

// ─── Documents: parse, validate, render ──────────────────────────────────────────────────────────

function runDocuments() {
  const fixturesDir = join(CONFORMANCE_DIR, 'documents', 'fixtures');
  const expectedDir = join(CONFORMANCE_DIR, 'documents', 'expected');
  if (!existsSync(fixturesDir)) {
    record('documents', '(none)', 'pass', 'no fixtures');
    return;
  }
  const fixtures = readdirSync(fixturesDir)
    .filter((f) => f.endsWith('.uwx.md'))
    .sort();

  for (const fixture of fixtures) {
    const id = fixture.replace(/\.uwx\.md$/, '');
    const fixturePath = join(fixturesDir, fixture);
    const fixtureContent = readFileSync(fixturePath, 'utf8');

    let parsed;
    try {
      parsed = parseUWFile(fixtureContent);
    } catch (e) {
      record('documents', id, 'fail', `parse threw: ${e.message}`);
      continue;
    }

    // Compare canonical parsed JSON.
    const actualParsed = canonicalParsed(parsed);
    const actualParsedStr = `${JSON.stringify(actualParsed, null, 2)}\n`;
    const expectedParsedPath = join(expectedDir, `${id}.parsed.json`);

    if (UPDATE) {
      writeFileSync(expectedParsedPath, actualParsedStr);
      record('documents', `${id} [parse]`, 'updated');
    } else if (!existsSync(expectedParsedPath)) {
      record('documents', `${id} [parse]`, 'fail', `missing baseline: ${basename(expectedParsedPath)}`);
    } else {
      const expected = readFileSync(expectedParsedPath, 'utf8');
      if (normalize(expected) === normalize(actualParsedStr)) {
        record('documents', `${id} [parse]`, 'pass');
      } else {
        record('documents', `${id} [parse]`, 'fail', 'parsed JSON differs from baseline');
      }
    }

    // Validation verdict. Valid fixtures used to assert nothing about
    // validation, so a rule escalation (warning → error) could flip
    // `uwmd validate` to exit 1 on a fixture with the suite still green —
    // the gap RFC 0027 Appendix A documented. The baseline freezes the
    // overall status and every (code, severity) pair, so both a new code
    // and a severity flip on an existing one are visible diffs.
    let validation;
    try {
      validation = validateUWFile(fixtureContent);
    } catch (e) {
      record('documents', `${id} [validate]`, 'fail', `validateUWFile threw: ${e.message}`);
      continue;
    }
    const issuePairs = [...new Map(
      (validation.issues ?? []).map((i) => [`${i.code} ${i.severity}`, { code: i.code, severity: i.severity }])
    ).values()].sort((a, b) => a.code.localeCompare(b.code) || a.severity.localeCompare(b.severity));
    const actualValidationStr = `${JSON.stringify({ overall_status: validation.overall_status, stage_readiness: validation.stage_readiness, issues: issuePairs, ...dealFlagPairs(validation) }, null, 2)}\n`;
    const expectedValidationPath = join(expectedDir, `${id}.validation.json`);

    if (UPDATE) {
      writeFileSync(expectedValidationPath, actualValidationStr);
      record('documents', `${id} [validate]`, 'updated');
    } else if (!existsSync(expectedValidationPath)) {
      record('documents', `${id} [validate]`, 'fail', `missing baseline: ${basename(expectedValidationPath)}`);
    } else {
      const expected = readFileSync(expectedValidationPath, 'utf8');
      if (normalize(expected) === normalize(actualValidationStr)) {
        record('documents', `${id} [validate]`, 'pass');
      } else {
        record('documents', `${id} [validate]`, 'fail', firstDifference(normalize(expected), normalize(actualValidationStr)));
      }
    }

    // Render comparisons (chat + summary).
    for (const fmt of ['chat', 'summary']) {
      let rendered;
      try {
        rendered = render(parsed, { format: fmt });
      } catch (e) {
        record('documents', `${id} [render-${fmt}]`, 'fail', `render threw: ${e.message}`);
        continue;
      }
      const ext = fmt === 'chat' ? 'txt' : 'md';
      const expectedPath = join(expectedDir, `${id}.rendered-${fmt}.${ext}`);
      const renderedText = typeof rendered === 'string'
        ? rendered
        : rendered.text ?? JSON.stringify(rendered, null, 2);

      if (UPDATE) {
        writeFileSync(expectedPath, `${renderedText.trimEnd()}\n`);
        record('documents', `${id} [render-${fmt}]`, 'updated');
      } else if (!existsSync(expectedPath)) {
        record('documents', `${id} [render-${fmt}]`, 'fail', `missing baseline: ${basename(expectedPath)}`);
      } else {
        const expected = readFileSync(expectedPath, 'utf8');
        if (normalize(expected) === normalize(renderedText)) {
          record('documents', `${id} [render-${fmt}]`, 'pass');
        } else {
          record('documents', `${id} [render-${fmt}]`, 'fail', `render-${fmt} differs from baseline`);
        }
      }
    }
  }
}

// ─── Documents: malformed (negative tests) ──────────────────────────────────────
// Fixtures here are intentionally broken in a way the validator must catch.
// Each <id>.uwx.md has a sibling <id>.expected.json declaring the validator
// codes that MUST appear in the validation result. Extra codes are allowed.

async function runMalformedDocuments() {
  const malformedDir = join(CONFORMANCE_DIR, 'documents', 'malformed');
  if (!existsSync(malformedDir)) return;

  const fixtures = readdirSync(malformedDir)
    .filter((f) => f.endsWith('.uwx.md'))
    .sort();

  for (const fixture of fixtures) {
    const id = fixture.replace(/\.uwx\.md$/, '');
    const fixturePath = join(malformedDir, fixture);
    const expectedPath = join(malformedDir, `${id}.expected.json`);

    if (!existsSync(expectedPath)) {
      record('documents', `malformed/${id}`, 'fail', `missing ${id}.expected.json`);
      continue;
    }

    const fixtureContent = readFileSync(fixturePath, 'utf8');
    let expected;
    try {
      expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
    } catch (e) {
      record('documents', `malformed/${id}`, 'fail', `expected.json is not valid JSON: ${e.message}`);
      continue;
    }

    const mustParse = expected.must_parse !== false;
    const expectedCodes = Array.isArray(expected.expected_codes) ? expected.expected_codes : Array.isArray(expected.issues) ? expected.issues.map(issue => issue.code) : [];
    if (expectedCodes.length === 0 && !(expected.must_parse === true && (Array.isArray(expected.metadata_issues) || Array.isArray(expected.payload_issues) || Array.isArray(expected.deal_flags)))) {
      record('documents', `malformed/${id}`, 'fail', 'expected.json has no expected_codes');
      continue;
    }

    if (!mustParse) {
      // A parse refusal is pinned by its code, as the Lite suite does:
      // "threw something" would let a reader that refuses for the wrong
      // reason pass.
      try {
        parseUWFile(fixtureContent);
        record('documents', `malformed/${id}`, 'fail', 'expected parse to throw, but it succeeded');
      } catch (e) {
        if (expectedCodes.includes(e.code)) {
          record('documents', `malformed/${id}`, 'pass', `parse refused with ${e.code}`);
        } else {
          record('documents', `malformed/${id}`, 'fail', `threw ${e.code ?? '(no code)'}, expected one of ${expectedCodes.join(', ')}: ${e.message}`);
        }
      }
      continue;
    }

    let parsed;
    try {
      parsed = parseUWFile(fixtureContent);
    } catch (e) {
      record('documents', `malformed/${id}`, 'fail', `expected parse to succeed but threw: ${e.message}`);
      if (hasValidateCase('documents', `malformed/${id}`)) record('documents', `malformed/${id} [validate]`, 'fail', 'parse threw');
      continue;
    }

    if (hasValidateCase('documents', `malformed/${id}`)) {
      // The policy is the rule under test, so provenance findings are part of
      // what a Verifier reports for this document (§V.3).
      const policiesPath = join(malformedDir, `${id}.policies.json`);
      const policies = existsSync(policiesPath) ? JSON.parse(readFileSync(policiesPath, 'utf8')) : undefined;
      let provenance;
      try {
        provenance = expectedCodes.some((c) => c.startsWith('POL-')) ? verifyProvenance(parsed, policies).issues ?? [] : null;
      } catch (e) {
        record('documents', `malformed/${id} [validate]`, 'fail', `verifyProvenance threw: ${e.message}`);
      }
      if (provenance !== undefined) recordValidationOnly('documents', `malformed/${id}`, join(malformedDir, `${id}.validation.json`), parsed, expectedCodes, provenance, fixtureContent);
    }

    let validation;
    try {
      validation = validateUWFile(fixtureContent);
    } catch (e) {
      record('documents', `malformed/${id}`, 'fail', `validateUWFile threw: ${e.message}`);
      continue;
    }

    // RFC0093/0094 controls pin exact closed predicates and cross-block pass order.
    // Authored expected rows are reviewed independently, never generated here.
    if (Array.isArray(expected.metadata_issues)) {
      const actual = validation.issues.filter(i => ['META-01', 'META-02', 'META-03', 'META-04', 'META-05', 'META-06'].includes(i.code))
        .map(({ code, severity, section, field }) => ({ code, severity, section, ...(field === undefined ? {} : { field }) }));
      if (!isDeepStrictEqual(actual, expected.metadata_issues)) {
        record('documents', `malformed/${id}`, 'fail', `metadata findings/order differ: ${JSON.stringify(actual)}`);
        continue;
      }
    }

    // RFC0096 authored controls pin only the closed new payload pass.
    if (Array.isArray(expected.payload_issues)) {
      const actual = validation.issues.filter(i => ['LU-05', 'REC-11', 'CS-03', 'WF-16'].includes(i.code))
        .map(({ code, severity, section, field }) => ({ code, severity, section, field }));
      if (!isDeepStrictEqual(actual, expected.payload_issues)) {
        record('documents', `malformed/${id}`, 'fail', `payload findings/order differ: ${JSON.stringify(actual)}`);
        continue;
      }
    }

    // RFC 0104: authored rows pin `field` spellings. Each row must appear among
    // the issues, compared as a multiset; order and extra issues are free.
    if (Array.isArray(expected.field_issues)) {
      const remaining = validation.issues.map(({ code, section, field }) => ({ code, section, field }));
      const missing = expected.field_issues.filter((row) => {
        const at = remaining.findIndex((i) => isDeepStrictEqual(i, { code: row.code, section: row.section, field: row.field }));
        if (at < 0) return true;
        remaining.splice(at, 1);
        return false;
      });
      if (missing.length > 0) {
        const seen = validation.issues.map(({ code, section, field }) => `${code}@${section}:${field}`).join(', ');
        record('documents', `malformed/${id}`, 'fail', `field rows not found: ${JSON.stringify(missing)}; saw ${seen}`);
        continue;
      }
    }

    // RFC 0109: authored deal-flag rows, compared as a multiset; no FV code may
    // remain among the issues.
    if (Array.isArray(expected.deal_flags)) {
      const remaining = validation.deal_flags.map(({ code, band, section, field }) => ({ code, band, section, field }));
      const missing = expected.deal_flags.filter((row) => {
        const at = remaining.findIndex((f) => isDeepStrictEqual(f, { code: row.code, band: row.band, section: row.section, field: row.field }));
        if (at < 0) return true;
        remaining.splice(at, 1);
        return false;
      });
      const leaked = validation.issues.filter((i) => i.code.startsWith('FV-')).map((i) => i.code);
      if (missing.length > 0 || remaining.length > 0 || leaked.length > 0) {
        const seen = validation.deal_flags.map(({ code, band, section, field }) => `${code}/${band}@${section}:${field}`).join(', ');
        record('documents', `malformed/${id}`, 'fail', `deal flags differ: missing ${JSON.stringify(missing)}, extra ${JSON.stringify(remaining)}, FV issues ${leaked.join(', ') || 'none'}; saw ${seen}`);
        continue;
      }
    }

    const actualCodes = new Set((validation.issues ?? []).map((m) => m.code));

    // If any expected code is INT-* or POL-*, also exercise the integrity
    // module (verifyChain is async; verifyProvenance is sync). Failures from
    // these checks are added to the actualCodes set so they count toward the
    // expected_codes match.
    const wantsIntegrity = expectedCodes.some((c) => c.startsWith('INT-'));
    const wantsPolicy    = expectedCodes.some((c) => c.startsWith('POL-'));
    if (wantsIntegrity) {
      try {
        const ir = await verifyChain(parsed);
        for (const i of ir.issues ?? []) actualCodes.add(i.code);
      } catch (e) {
        record('documents', `malformed/${id}`, 'fail', `verifyChain threw: ${e.message}`);
        continue;
      }
    }
    if (wantsPolicy) {
      try {
        // Optional sibling policies.json — used when default policies don't
        // naturally trigger the targeted POL-* code (e.g. POL-01 needs an
        // authority restriction not present in the builtin set).
        const policiesPath = join(malformedDir, `${id}.policies.json`);
        const policies = existsSync(policiesPath)
          ? JSON.parse(readFileSync(policiesPath, 'utf8'))
          : undefined;
        const pr = verifyProvenance(parsed, policies);
        for (const i of pr.issues ?? []) actualCodes.add(i.code);
      } catch (e) {
        record('documents', `malformed/${id}`, 'fail', `verifyProvenance threw: ${e.message}`);
        continue;
      }
    }

    const missing = expectedCodes.filter((c) => !actualCodes.has(c));
    if (missing.length > 0) {
      const seen = Array.from(actualCodes).sort().join(', ') || '(none)';
      record(
        'documents',
        `malformed/${id}`,
        'fail',
        `validator did not surface ${missing.join(', ')} — saw: [${seen}]`,
      );
    } else {
      record('documents', `malformed/${id}`, 'pass');
    }
  }
}

// ─── Starter editor ──────────────────────────────────────────────────────────

async function runEditor() {
  const baseDir = join(CONFORMANCE_DIR, 'starter/editor', 'fixtures');
  if (!existsSync(baseDir)) {
    record('starter-editor', '(none)', 'pass', 'no fixtures');
    return;
  }
  const scenarios = readdirSync(baseDir).filter((d) => statSync(join(baseDir, d)).isDirectory());

  for (const scenario of scenarios) {
    const dir = join(baseDir, scenario);
    const beforePath = join(dir, 'before.uwx.md');
    const opPath = join(dir, 'operation.json');
    const afterPath = join(dir, 'after.uwx.md');
    const ctxPath = join(dir, 'context.json');
    const optionsPath = join(dir, 'options.json');
    const expectedErrorPath = join(dir, 'expected-error.json');

    if (!existsSync(beforePath) || !existsSync(opPath)) {
      record('starter-editor', scenario, 'fail', 'missing before.uwx.md or operation.json');
      continue;
    }

    const beforeContent = readFileSync(beforePath, 'utf8');
    const op = JSON.parse(readFileSync(opPath, 'utf8'));
    const ctx = existsSync(ctxPath)
      ? JSON.parse(readFileSync(ctxPath, 'utf8'))
      : { actor: 'conformance', source: 'manual' };
    const options = existsSync(optionsPath)
      ? JSON.parse(readFileSync(optionsPath, 'utf8'))
      : {};

    const parsed = parseUWFile(beforeContent);
    // When the fixture exercises hash-stamping, applyEditAsync is required.
    const result = options.integrity
      ? await applyEditAsync(beforeContent, parsed, op, ctx, undefined, options)
      : applyEdit(beforeContent, parsed, op, ctx, undefined, options);

    // Negative-path scenario: expected-error.json declares the code/category
    // that applyEdit must fail with.
    if (existsSync(expectedErrorPath)) {
      const expectedErr = JSON.parse(readFileSync(expectedErrorPath, 'utf8'));
      if (result.ok) {
        record('starter-editor', scenario, 'fail', `expected error '${expectedErr.code}' but applyEdit succeeded`);
      } else if (result.error?.code !== expectedErr.code) {
        record('starter-editor', scenario, 'fail', `expected error '${expectedErr.code}', got '${result.error?.code}'`);
      } else {
        record('starter-editor', scenario, 'pass');
      }
      continue;
    }

    if (!result.ok) {
      record('starter-editor', scenario, 'fail', `applyEdit returned error: [${result.error?.code}] ${result.error?.message}`);
      continue;
    }

    // Strip volatile timestamps before comparison so the baseline is stable.
    const after = stripVolatileFields(result.content);

    if (UPDATE) {
      writeFileSync(afterPath, after);
      record('starter-editor', scenario, 'updated');
    } else if (!existsSync(afterPath)) {
      record('starter-editor', scenario, 'fail', 'missing after.uwx.md baseline');
    } else {
      const expected = stripVolatileFields(readFileSync(afterPath, 'utf8'));
      if (normalize(expected) === normalize(after)) {
        record('starter-editor', scenario, 'pass');
      } else {
        record('starter-editor', scenario, 'fail', 'output differs from after.uwx.md (with volatile fields stripped)');
      }
    }
  }
}

// Strip timestamps and other run-time-volatile values so byte comparisons
// against the after.uwx.md baseline are deterministic.
function stripVolatileFields(text) {
  return text
    .replace(/last_modified:\s*"[^"]*"/g, 'last_modified: "<volatile>"')
    .replace(/"timestamp":\s*"[^"]*"/g, '"timestamp": "<volatile>"')
    .replace(/ts=\S+/g, 'ts=<volatile>')
    // content_hash is computed from a canonicalization that includes the
    // (volatile) timestamp, so it is itself volatile across runs. parent_hash
    // is stamped from the prior head's content_hash, which is fixture-known
    // and therefore stable — leave it intact.
    .replace(/"content_hash":\s*"[0-9a-f]{64}"/g, '"content_hash": "<volatile>"');
}

// ─── Calculations ───────────────────────────────────────────────────────

function runCalculations() {
  const baseDir = join(CONFORMANCE_DIR, 'calc', 'fixtures');
  if (!existsSync(baseDir)) {
    record('calc', '(none)', 'pass', 'no fixtures');
    return;
  }
  const scenarios = readdirSync(baseDir).filter((d) => statSync(join(baseDir, d)).isDirectory());

  for (const scenario of scenarios) {
    const dir = join(baseDir, scenario);
    const dealPath = join(dir, 'deal.uwx.md');
    const calcPath = join(dir, 'calc.json');
    const expectedPath = join(dir, 'expected-result.json');

    if (!existsSync(dealPath) || !existsSync(calcPath)) {
      record('calc', scenario, 'fail', 'missing deal.uwx.md or calc.json');
      continue;
    }

    const parsed = parseUWFile(readFileSync(dealPath, 'utf8'));
    const decl = JSON.parse(readFileSync(calcPath, 'utf8'));
    // Optional caller context (RFC 0066 variant cases): the same validated
    // transport `uwmd calc --calc-context` reads, so both runners agree.
    const contextPath = join(dir, 'calc-context.json');
    const context = existsSync(contextPath)
      ? parseCalculationContext(JSON.parse(readFileSync(contextPath, 'utf8')))
      : {};
    const result = evaluateCalc(decl, { parsed, prior_results: {}, locale: 'en-US', ...context });

    // Strip transient fields (display formatting may vary across locale extensions).
    const projected = {
      calc_id: result.calc_id,
      ok: result.ok,
      value: result.value,
      ...(result.unit ? { unit: result.unit } : {}),
      ...(result.error ? { error: { code: result.error.code, category: result.error.category } } : {}),
    };
    const projectedStr = `${JSON.stringify(projected, null, 2)}\n`;

    if (UPDATE) {
      writeFileSync(expectedPath, projectedStr);
      record('calc', scenario, 'updated');
    } else if (!existsSync(expectedPath)) {
      record('calc', scenario, 'fail', 'missing expected-result.json');
    } else {
      const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
      if (deepEqual(expected, projected)) {
        record('calc', scenario, 'pass');
      } else {
        record('calc', scenario, 'fail', `result differs: ${JSON.stringify(projected)} vs ${JSON.stringify(expected)}`);
      }
    }
  }
}

// ─── Starter refinement: dependency graph extraction ───────────────────
// Each fixture lives in a directory with `deal.uwx.md` and a sibling
// `expected-graph.json` declaring the canonical projection of
// `extractDependencyGraph(parsed)`. Only Map-typed fields are projected (sets
// become sorted arrays).
//
// CAPABILITY: `refinement`. **No tier requires this** — protocol II.3 lists
// Verifier calculation requirements and a dependency graph is not among
// them. These fixtures live under starter/refinement/, and
// II.6 is explicit that directory membership is not a normative signal: a calc
// host that does not project a dependency graph is still a conforming calc
// host. The RFC 0004 driver agrees, generating zero cases here.

async function runRefinement() {
  const baseDir = join(CONFORMANCE_DIR, 'starter', 'refinement');
  if (!existsSync(baseDir)) return;
  const scenarios = readdirSync(baseDir).filter((d) => statSync(join(baseDir, d)).isDirectory());
  for (const scenario of scenarios) {
    const dir = join(baseDir, scenario);
    const dealPath = join(dir, 'deal.uwx.md');
    const expectedPath = join(dir, 'expected-graph.json');
    if (!existsSync(dealPath)) {
      record('starter-refinement', scenario, 'fail', 'missing deal.uwx.md');
      continue;
    }
    const parsed = parseUWFile(readFileSync(dealPath, 'utf8'));
    const graph = extractDependencyGraph(parsed);
    const projected = projectGraph(graph);
    const projectedStr = `${JSON.stringify(projected, null, 2)}\n`;
    if (UPDATE) {
      writeFileSync(expectedPath, projectedStr);
      record('starter-refinement', scenario, 'updated');
    } else if (!existsSync(expectedPath)) {
      record('starter-refinement', scenario, 'fail', 'missing expected-graph.json');
    } else {
      const expected = readFileSync(expectedPath, 'utf8');
      if (normalize(expected) === normalize(projectedStr)) {
        record('starter-refinement', scenario, 'pass');
      } else {
        record('starter-refinement', scenario, 'fail', 'extracted graph differs from baseline');
      }
    }
  }
}

function projectGraph(graph) {
  const sortKeys = (obj) => Object.fromEntries(Object.keys(obj).sort().map((k) => [k, obj[k]]));
  const outputs = sortKeys(Object.fromEntries(
    [...graph.outputs.entries()].map(([id, set]) => [id, [...set].sort()]),
  ));
  const inputs = sortKeys(Object.fromEntries(
    [...graph.inputs.entries()].map(([path, set]) => [path, [...set].sort()]),
  ));
  const formulas = sortKeys(Object.fromEntries(graph.formulas.entries()));
  return { outputs, inputs, formulas };
}

function deepEqual(a, b) {
  if (a === b) return true;
  if (typeof a !== typeof b) return false;
  if (typeof a !== 'object' || a === null || b === null) return false;
  const ak = Object.keys(a).sort();
  const bk = Object.keys(b).sort();
  if (ak.length !== bk.length || !ak.every((k, i) => k === bk[i])) return false;
  return ak.every((k) => deepEqual(a[k], b[k]));
}

function firstDifference(expected, actual) {
  const e = expected.split('\n');
  const a = actual.split('\n');
  for (let i = 0; i < Math.max(e.length, a.length); i++) {
    if (e[i] !== a[i]) {
      return `line ${i + 1}: expected ${JSON.stringify(e[i] ?? '<eof>')} got ${JSON.stringify(a[i] ?? '<eof>')}`;
    }
  }
  return 'documents differ but no line-level difference found';
}

// ─── Lite: parse → canonicalize → render → compile → project ─────────────────
// UW Lite (`spec/UW_LITE_SPEC.md`) is a source representation rather than a
// protocol tier, so it runs under the name `lite`. Each fixture in `fixtures/`
// must parse cleanly and then freeze five artifacts: the RFC 8785 financial
// canonical form, its SHA-256 digest, the canonical rendering, the
// deal-summary-v1 compilation report plus UWX serialization, and the UWX→Lite
// projection. `malformed/` covers parse-time errors, `compile/` covers
// bridge-time errors, and `equivalence.json` asserts that fixtures differing
// only along spec §6 excluded axes share one digest.

const LITE_DIR = join(CONFORMANCE_DIR, 'lite');

// Computed with stock node:crypto rather than the library's own hash helper,
// so a frozen digest means something to a third-party implementer.
function liteDigest(canonical) {
  return `sha256:${createHash('sha256').update(canonical, 'utf8').digest('hex')}`;
}

function liteBaseline(scenario, file, actual) {
  const expectedDir = join(LITE_DIR, 'expected');
  if (!existsSync(expectedDir)) mkdirSync(expectedDir, { recursive: true });
  const path = join(expectedDir, file);
  if (UPDATE) {
    writeFileSync(path, actual);
    record('lite', scenario, 'updated');
  } else if (!existsSync(path)) {
    record('lite', scenario, 'fail', `missing baseline: ${file}`);
  } else if (normalize(readFileSync(path, 'utf8')) === normalize(actual)) {
    record('lite', scenario, 'pass');
  } else {
    record('lite', scenario, 'fail', `output differs from ${file}`);
  }
}

function errorCodes(issues) {
  return (issues ?? []).filter((i) => i.severity === 'error').map((i) => i.code);
}

function runLiteFixtures() {
  const dir = join(LITE_DIR, 'fixtures');
  if (!existsSync(dir)) return;
  const fixtures = readdirSync(dir).filter((f) => f.endsWith('.uw.md')).sort();

  for (const fixture of fixtures) {
    const id = fixture.replace(/\.uw\.md$/, '');
    const source = readFileSync(join(dir, fixture), 'utf8');

    let parsed;
    try {
      parsed = parseUWLite(source);
    } catch (e) {
      record('lite', `${id} [parse]`, 'fail', `parse threw: ${e.message}`);
      continue;
    }
    const parseErrors = errorCodes(parsed.issues);
    if (parseErrors.length > 0) {
      record('lite', `${id} [parse]`, 'fail', `expected a clean parse, saw: ${parseErrors.join(', ')}`);
      continue;
    }
    record('lite', `${id} [parse]`, 'pass');

    let canonical;
    try {
      canonical = canonicalizeUWLiteFinancial(parsed);
    } catch (e) {
      record('lite', `${id} [canonical]`, 'fail', `canonicalization threw: ${e.message}`);
      continue;
    }
    liteBaseline(`${id} [canonical]`, `${id}.canonical.json`, `${canonical}\n`);
    liteBaseline(`${id} [digest]`, `${id}.digest.txt`, `${liteDigest(canonical)}\n`);

    const rendered = renderCanonicalUWLite(parsed);
    liteBaseline(`${id} [render]`, `${id}.rendered.uw.md`, `${rendered.trimEnd()}\n`);

    // Spec §7: parsing a canonical rendering must yield the same financial
    // canonical form as the source. An invariant, so it carries no baseline.
    try {
      const reparsed = parseUWLite(rendered);
      const reErrors = errorCodes(reparsed.issues);
      if (reErrors.length > 0) {
        record('lite', `${id} [render-roundtrip]`, 'fail', `canonical rendering does not re-parse cleanly: ${reErrors.join(', ')}`);
      } else if (canonicalizeUWLiteFinancial(reparsed) !== canonical) {
        record('lite', `${id} [render-roundtrip]`, 'fail', 'canonical rendering yields a different financial canonical form');
      } else {
        record('lite', `${id} [render-roundtrip]`, 'pass');
      }
    } catch (e) {
      record('lite', `${id} [render-roundtrip]`, 'fail', `re-parse of canonical rendering threw: ${e.message}`);
    }

    const compiled = compileUWLite(parsed);
    liteBaseline(
      `${id} [compile-report]`,
      `${id}.compile.json`,
      `${JSON.stringify({ ok: compiled.ok, report: compiled.report }, null, 2)}\n`,
    );
    if (!compiled.ok) {
      record('lite', `${id} [compile]`, 'fail', `fixtures/ documents must compile; saw: ${errorCodes(compiled.report.issues).join(', ')}`);
      continue;
    }
    const uwxText = `${stringifyUWX(compiled.envelope).trimEnd()}\n`;
    liteBaseline(`${id} [uwx]`, `${id}.uwx.md`, uwxText);

    // The compiled UWX keeps the Lite source in x_uw_lite_source; a UWX reader
    // must still read it as UWX and recover the same envelope (issue #408).
    try {
      const detected = detectUWSourceRepresentation(uwxText, `${id}.uwx.md`).representation;
      if (detected !== 'uwx-markdown') {
        record('lite', `${id} [uwx-read]`, 'fail', `compiled UWX detected as ${detected}`);
      } else if (
        canonicalizeUWEnvelope(toUWEnvelope(parseUWFile(uwxText))) !== canonicalizeUWEnvelope(compiled.envelope)
      ) {
        record('lite', `${id} [uwx-read]`, 'fail', 'reading the compiled UWX yields a different envelope');
      } else {
        record('lite', `${id} [uwx-read]`, 'pass');
      }
    } catch (e) {
      record('lite', `${id} [uwx-read]`, 'fail', `reading the compiled UWX threw: ${e.message}`);
    }

    const projection = projectUWEnvelopeToLite(compiled.envelope);
    liteBaseline(
      `${id} [projection-report]`,
      `${id}.projection.json`,
      `${JSON.stringify(projection.report, null, 2)}\n`,
    );
    liteBaseline(`${id} [projection]`, `${id}.projected.uw.md`, `${projection.content.trimEnd()}\n`);
  }
}

// Parse-time negative tests. Each <id>.uw.md has an <id>.expected.json naming
// the codes that MUST appear; extras are allowed. `must_parse: false` means
// parseUWLite is required to throw a UWLiteError with a listed code.
function runLiteMalformed() {
  const dir = join(LITE_DIR, 'malformed');
  if (!existsSync(dir)) return;
  const fixtures = readdirSync(dir).filter((f) => f.endsWith('.uw.md')).sort();

  for (const fixture of fixtures) {
    const id = fixture.replace(/\.uw\.md$/, '');
    const expectedPath = join(dir, `${id}.expected.json`);
    if (!existsSync(expectedPath)) {
      record('lite', `malformed/${id}`, 'fail', `missing ${id}.expected.json`);
      continue;
    }
    let expected;
    try {
      expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
    } catch (e) {
      record('lite', `malformed/${id}`, 'fail', `expected.json is not valid JSON: ${e.message}`);
      continue;
    }
    const expectedCodes = Array.isArray(expected.expected_codes) ? expected.expected_codes : [];
    if (expectedCodes.length === 0) {
      record('lite', `malformed/${id}`, 'fail', 'expected.json has no expected_codes');
      continue;
    }
    const mustParse = expected.must_parse !== false;
    const source = readFileSync(join(dir, fixture), 'utf8');

    // Representation detection by name and content (RFC 0081 §4): a refusal
    // here is pinned by its code, before any Lite parse is attempted.
    if (expected.detect === true) {
      try {
        detectUWSourceRepresentation(source, fixture);
        record('lite', `malformed/${id}`, 'fail', 'expected detection to refuse, but it succeeded');
      } catch (e) {
        record('lite', `malformed/${id}`, expectedCodes.includes(e.code) ? 'pass' : 'fail',
          expectedCodes.includes(e.code) ? `detection refused with ${e.code}` : `threw ${e.code ?? '(no code)'}, expected one of ${expectedCodes.join(', ')}`);
      }
      continue;
    }

    let parsed;
    try {
      parsed = parseUWLite(source);
    } catch (e) {
      if (mustParse) {
        record('lite', `malformed/${id}`, 'fail', `expected parse to succeed but threw: ${e.message}`);
      } else if (!expectedCodes.includes(e.code)) {
        record('lite', `malformed/${id}`, 'fail', `threw ${e.code ?? '(no code)'}, expected one of ${expectedCodes.join(', ')}`);
      } else {
        record('lite', `malformed/${id}`, 'pass');
      }
      continue;
    }
    if (!mustParse) {
      record('lite', `malformed/${id}`, 'fail', 'expected parse to throw, but it succeeded');
      continue;
    }

    const actual = new Set((parsed.issues ?? []).map((i) => i.code));
    const missing = expectedCodes.filter((c) => !actual.has(c));
    if (missing.length > 0) {
      const seen = [...actual].sort().join(', ') || '(none)';
      record('lite', `malformed/${id}`, 'fail', `parser did not surface ${missing.join(', ')} — saw: [${seen}]`);
    } else {
      record('lite', `malformed/${id}`, 'pass');
    }
  }
}

// Bridge-time negative tests: these documents parse cleanly but must be
// rejected by compileUWLite with the declared codes.
function runLiteCompile() {
  const dir = join(LITE_DIR, 'compile');
  if (!existsSync(dir)) return;
  const fixtures = readdirSync(dir).filter((f) => f.endsWith('.uw.md')).sort();

  for (const fixture of fixtures) {
    const id = fixture.replace(/\.uw\.md$/, '');
    const expectedPath = join(dir, `${id}.expected.json`);
    if (!existsSync(expectedPath)) {
      record('lite', `compile/${id}`, 'fail', `missing ${id}.expected.json`);
      continue;
    }
    const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
    const expectedCodes = Array.isArray(expected.expected_codes) ? expected.expected_codes : [];
    if (expectedCodes.length === 0) {
      record('lite', `compile/${id}`, 'fail', 'expected.json has no expected_codes');
      continue;
    }

    let parsed;
    try {
      parsed = parseUWLite(readFileSync(join(dir, fixture), 'utf8'));
    } catch (e) {
      record('lite', `compile/${id}`, 'fail', `parse threw: ${e.message}`);
      continue;
    }
    const parseErrors = errorCodes(parsed.issues);
    if (parseErrors.length > 0) {
      record('lite', `compile/${id}`, 'fail', `compile fixtures must parse cleanly (move to malformed/); saw: ${parseErrors.join(', ')}`);
      continue;
    }

    const compiled = compileUWLite(parsed);
    if (compiled.ok) {
      record('lite', `compile/${id}`, 'fail', `expected compilation to fail with ${expectedCodes.join(', ')}, but it succeeded`);
      continue;
    }
    const actual = new Set((compiled.report.issues ?? []).map((i) => i.code));
    const missing = expectedCodes.filter((c) => !actual.has(c));
    if (missing.length > 0) {
      const seen = [...actual].sort().join(', ') || '(none)';
      record('lite', `compile/${id}`, 'fail', `compiler did not surface ${missing.join(', ')} — saw: [${seen}]`);
    } else {
      record('lite', `compile/${id}`, 'pass');
    }
  }
}

// Spec §6 excludes labels, headings, prose, field order, bullet character,
// whitespace, comma grouping, and equivalent numeric spellings from the
// canonical form. Fixtures in one group differ only along those axes and so
// must share a single digest.
function runLiteEquivalence() {
  const manifestPath = join(LITE_DIR, 'equivalence.json');
  if (!existsSync(manifestPath)) return;
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));

  for (const group of manifest.groups ?? []) {
    const digests = new Map();
    let broken = false;
    for (const id of group.fixtures ?? []) {
      const path = join(LITE_DIR, 'fixtures', `${id}.uw.md`);
      if (!existsSync(path)) {
        record('lite', `equivalence/${group.id}`, 'fail', `missing fixture ${id}.uw.md`);
        broken = true;
        break;
      }
      try {
        digests.set(id, liteDigest(canonicalizeUWLiteFinancial(parseUWLite(readFileSync(path, 'utf8')))));
      } catch (e) {
        record('lite', `equivalence/${group.id}`, 'fail', `${id} failed to canonicalize: ${e.message}`);
        broken = true;
        break;
      }
    }
    if (broken) continue;
    if (digests.size < 2) {
      record('lite', `equivalence/${group.id}`, 'fail', 'an equivalence group needs at least two fixtures');
      continue;
    }
    if (new Set(digests.values()).size === 1) {
      record('lite', `equivalence/${group.id}`, 'pass');
    } else {
      const detail = [...digests].map(([id, d]) => `${id}=${d.slice(0, 23)}…`).join(', ');
      record('lite', `equivalence/${group.id}`, 'fail', `expected one shared digest, got ${detail}`);
    }
  }
}

// ─── Receipts: issue → verify → refuse ───────────────────────────────────────
// Verification receipts (`spec/UW_RECEIPT.md`, RFC 0016) are a detached
// artifact rather than a protocol tier, so like `lite` this suite is named.
//
//   issue/<scenario>/    deal.{uw,uwx}.md + expected-receipt.json (issued_at stubbed)
//   verify/<scenario>/   deal.* + receipt.json + expected-verdict.json
//   refuse/<scenario>/   deal.* + expected.json naming the ReceiptError code
//
// Two invariants are asserted without a baseline, so they bind any
// implementation regardless of our frozen output: re-issuance over an
// unmodified record reproduces the same subject digest and results, and a
// verifier always lands on exactly one of the three verdicts.

const RECEIPTS_DIR = join(CONFORMANCE_DIR, 'receipts');
const RECEIPT_ISSUED_AT = '2026-08-09T00:00:00Z';
const RECEIPT_ISSUER = 'conformance';

function receiptScenarios(kind) {
  const dir = join(RECEIPTS_DIR, kind);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((name) => statSync(join(dir, name)).isDirectory())
    .sort()
    .map((name) => ({ id: name, dir: join(dir, name) }));
}

function receiptDeal(scenarioDir) {
  const file = readdirSync(scenarioDir).find((f) => f.endsWith('.uw.md') || f.endsWith('.uwx.md'));
  if (!file) return null;
  return { path: join(scenarioDir, file), source: readFileSync(join(scenarioDir, file), 'utf8') };
}

function receiptBaseline(scenario, path, actual) {
  if (UPDATE) {
    writeFileSync(path, actual);
    record('receipts', scenario, 'updated');
  } else if (!existsSync(path)) {
    record('receipts', scenario, 'fail', `missing baseline: ${basename(path)}`);
  } else if (normalize(readFileSync(path, 'utf8')) === normalize(actual)) {
    record('receipts', scenario, 'pass');
  } else {
    record('receipts', scenario, 'fail', `output differs from ${basename(path)}`);
  }
}

async function runReceiptIssue() {
  for (const { id, dir } of receiptScenarios('issue')) {
    const deal = receiptDeal(dir);
    if (!deal) {
      record('receipts', `issue/${id}`, 'fail', 'no deal.uw.md or deal.uwx.md in scenario');
      continue;
    }

    let receipt;
    try {
      receipt = await issueReceipt(deal.source, {
        filename: deal.path,
        issued_at: RECEIPT_ISSUED_AT,
        issuer: RECEIPT_ISSUER,
      });
    } catch (e) {
      record('receipts', `issue/${id}`, 'fail', `issuance threw: ${e.message}`);
      continue;
    }

    receiptBaseline(
      `issue/${id}`,
      join(dir, 'expected-receipt.json'),
      `${JSON.stringify(receipt, null, 2)}\n`,
    );

    // §4 re-issuance stability — asserted directly, not against a baseline.
    try {
      const again = await issueReceipt(deal.source, {
        filename: deal.path,
        issued_at: '2027-01-01T00:00:00Z',
        issuer: RECEIPT_ISSUER,
      });
      const stable =
        again.subject.digest === receipt.subject.digest &&
        JSON.stringify(again.computation.results) === JSON.stringify(receipt.computation.results);
      record(
        'receipts',
        `issue/${id} [re-issuance stable]`,
        stable ? 'pass' : 'fail',
        stable ? undefined : 're-issuance changed the subject digest or the results',
      );
    } catch (e) {
      record('receipts', `issue/${id} [re-issuance stable]`, 'fail', `re-issuance threw: ${e.message}`);
    }
  }
}

// RFC 0115 D4: each verify scenario runs twice. With the builtin packs it is a
// starter check (packs are starter products, RFC 0078). Without a pack it is
// the Verifier check, `verify/<id> [pack-less]`: RFC 0123 recomputes dictionary
// assertions before retaining unavailable named-pack coverage as RCP-05. Its expectation is expected-verdict-pack-less.json where the
// pack changes the outcome, otherwise the scenario's expected-verdict.json.
async function runReceiptVerify(packLess = false) {
  for (const { id, dir } of receiptScenarios('verify')) {
    const scenario = packLess ? `verify/${id} [pack-less]` : `verify/${id}`;
    const deal = receiptDeal(dir);
    const receiptPath = join(dir, 'receipt.json');
    const packLessPath = join(dir, 'expected-verdict-pack-less.json');
    const expectedPath = packLess && existsSync(packLessPath) ? packLessPath : join(dir, 'expected-verdict.json');
    if (!deal) {
      record('receipts', scenario, 'fail', 'no deal document in scenario');
      continue;
    }
    if (!existsSync(receiptPath) || !existsSync(expectedPath)) {
      record('receipts', scenario, 'fail', 'missing receipt.json or expected-verdict.json');
      continue;
    }

    const receipt = JSON.parse(readFileSync(receiptPath, 'utf8'));
    const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));

    // Optional sibling inputs.json — the referenced-input digests this verifier
    // is meant to hold (receipt format 1.1, UW_RECEIPT §10). Absent means
    // "holds none", which is the market-data-absent scenario rather than a
    // fixture defect, so its absence is deliberately not an error.
    const inputsPath = join(dir, 'inputs.json');
    const inputs = existsSync(inputsPath)
      ? JSON.parse(readFileSync(inputsPath, 'utf8'))
      : undefined;

    // A receipt a verifier must refuse to read at all (RFC 0081 §7): pinned by
    // its code, never by "threw something".
    if (expected.refused_code) {
      try {
        assertUWReceipt(receipt);
        record('receipts', scenario, 'fail', `expected ${expected.refused_code}, but the receipt was read`);
      } catch (e) {
        record('receipts', scenario, e.code === expected.refused_code ? 'pass' : 'fail',
          e.code === expected.refused_code ? `refused with ${e.code}` : `threw ${e.code ?? '(no code)'}, expected ${expected.refused_code}`);
      }
      continue;
    }

    let result;
    try {
      assertUWReceipt(receipt);
      result = await verifyReceipt(receipt, deal.source, {
        filename: deal.path,
        ...(packLess ? { packs: [] } : {}),
        ...(inputs ? { inputs } : {}),
      });
    } catch (e) {
      record('receipts', scenario, 'fail', `verification threw: ${e.message}`);
      continue;
    }

    if (!['verified', 'failed', 'unverifiable'].includes(result.verdict)) {
      record('receipts', scenario, 'fail', `verdict outside the three-state set: ${result.verdict}`);
      continue;
    }
    if (result.verdict !== expected.verdict) {
      record('receipts', scenario, 'fail', `expected ${expected.verdict}, got ${result.verdict}`);
      continue;
    }

    if (expected.recomputed_ids && JSON.stringify((result.recomputed ?? []).map(r => r.calc_id).sort()) !== JSON.stringify(expected.recomputed_ids)) {
      record('receipts', scenario, 'fail', 'wrong recomputed result subset'); continue;
    }
    const seen = new Set(result.issues.map((i) => i.code));
    const missing = (expected.expected_codes ?? []).filter((c) => !seen.has(c));
    if (missing.length > 0) {
      const list = [...seen].sort().join(', ') || '(none)';
      record('receipts', scenario, 'fail', `did not surface ${missing.join(', ')} — saw: [${list}]`);
    } else {
      record('receipts', scenario, 'pass');
    }
  }
}

async function runReceiptRefuse() {
  for (const { id, dir } of receiptScenarios('refuse')) {
    const deal = receiptDeal(dir);
    const expectedPath = join(dir, 'expected.json');
    if (!deal || !existsSync(expectedPath)) {
      record('receipts', `refuse/${id}`, 'fail', 'missing deal document or expected.json');
      continue;
    }
    const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));

    try {
      await issueReceipt(deal.source, { filename: deal.path, issued_at: RECEIPT_ISSUED_AT });
      record('receipts', `refuse/${id}`, 'fail', 'issuance succeeded where it must refuse');
    } catch (e) {
      if (e.code === expected.expected_code) {
        record('receipts', `refuse/${id}`, 'pass');
      } else {
        record('receipts', `refuse/${id}`, 'fail', `threw ${e.code ?? '(no code)'}, expected ${expected.expected_code}`);
      }
    }
  }
}

// ─── Market-data suite (RFC 0022) ────────────────────────────────────────────
//
//   valid/<scenario>/     doc.uwx.md + expected.json (identity + observations)
//   reject/<scenario>/    doc.uwx.md + expected.json naming the MD-* code
//   resolve/<scenario>/   docs/*.uwx.md + case.json + expected.json
//   promote/<scenario>/   doc.uwx.md + case.json + expected.json
//
// The attribution requirements are each proved to *fail* rather than store a
// blank, because the failure mode this profile exists to prevent is a number
// sitting in a file that nothing can trace.

const MARKET_DATA_DIR = join(CONFORMANCE_DIR, 'market-data');

function readMarketDoc(path) {
  return parseMarketDataDocument(parseUWFile(readFileSync(path, 'utf8'), { filename: path }));
}

function marketScenarios(kind) {
  const dir = join(MARKET_DATA_DIR, kind);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => ({ id: e.name, dir: join(dir, e.name) }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

async function runMarketData() {
  if (!existsSync(MARKET_DATA_DIR)) {
    record('market-data', '(none)', 'pass', 'no market-data fixtures');
    return;
  }

  for (const { id, dir } of marketScenarios('valid')) {
    const expected = JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8'));
    try {
      const doc = readMarketDoc(join(dir, 'doc.uwx.md'));
      const actual = {
        document_id: doc.document_id,
        as_of: doc.as_of,
        provider: doc.provider,
        geo: doc.geo,
        observation_count: doc.observations.length,
      };
      const diff = Object.entries(expected).find(([k, v]) => JSON.stringify(actual[k]) !== JSON.stringify(v));
      if (diff) {
        record('market-data', `valid/${id}`, 'fail', `${diff[0]}: expected ${JSON.stringify(diff[1])}, got ${JSON.stringify(actual[diff[0]])}`);
      } else {
        record('market-data', `valid/${id}`, 'pass');
      }
    } catch (e) {
      record('market-data', `valid/${id}`, 'fail', `parse threw: ${e.message}`);
    }
  }

  for (const { id, dir } of marketScenarios('reject')) {
    const expected = JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8'));
    try {
      readMarketDoc(join(dir, 'doc.uwx.md'));
      record('market-data', `reject/${id}`, 'fail', 'parsed where it must refuse');
    } catch (e) {
      if (e.code === expected.expected_code) {
        record('market-data', `reject/${id}`, 'pass', `${e.code}`);
      } else {
        record('market-data', `reject/${id}`, 'fail', `threw ${e.code ?? '(no code)'}, expected ${expected.expected_code}`);
      }
    }
  }

  for (const { id, dir } of marketScenarios('resolve')) {
    const testCase = JSON.parse(readFileSync(join(dir, 'case.json'), 'utf8'));
    const expected = JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8'));
    const docsDir = join(dir, 'docs');
    const docs = readdirSync(docsDir)
      .filter((f) => f.endsWith('.uwx.md'))
      .sort()
      .map((f) => readMarketDoc(join(docsDir, f)));

    // `now` is pinned per fixture: a staleness assertion that depended on the
    // wall clock would pass today and fail in three months.
    const now = new Date(testCase.now);

    let selected;
    try {
      selected = selectCurrentMarketData(docs);
    } catch (e) {
      if (expected.expected_code && e.code === expected.expected_code) {
        record('market-data', `resolve/${id}`, 'pass', `${e.code}`);
      } else {
        record('market-data', `resolve/${id}`, 'fail', `selection threw ${e.code ?? e.message}`);
      }
      continue;
    }
    if (expected.expected_code) {
      record('market-data', `resolve/${id}`, 'fail', `expected ${expected.expected_code}, selection succeeded`);
      continue;
    }

    if (expected.selected_document_id && selected.document_id !== expected.selected_document_id) {
      record('market-data', `resolve/${id}`, 'fail', `selected ${selected.document_id}, expected ${expected.selected_document_id}`);
      continue;
    }

    const deal = parseUWFile(readFileSync(join(dir, 'deal.uwx.md'), 'utf8'));
    const resolved = resolveValue(testCase.field_path, deal, {
      market: createDocumentMarketData(selected, { now }),
    });
    if (resolved.step !== expected.step) {
      record('market-data', `resolve/${id}`, 'fail', `step ${resolved.step}, expected ${expected.step}`);
      continue;
    }
    if ('value' in expected && JSON.stringify(resolved.value) !== JSON.stringify(expected.value)) {
      record('market-data', `resolve/${id}`, 'fail', `value ${JSON.stringify(resolved.value)}, expected ${JSON.stringify(expected.value)}`);
      continue;
    }
    record('market-data', `resolve/${id}`, 'pass', `${resolved.step}`);
  }

  for (const { id, dir } of marketScenarios('promote')) {
    const testCase = JSON.parse(readFileSync(join(dir, 'case.json'), 'utf8'));
    const expected = JSON.parse(readFileSync(join(dir, 'expected.json'), 'utf8'));
    const doc = readMarketDoc(join(dir, 'doc.uwx.md'));

    let promoted;
    try {
      promoted = promoteMarketObservation({
        document: doc,
        field_path: testCase.field_path,
        digest: testCase.digest,
        ...(testCase.rationale ? { rationale: testCase.rationale } : {}),
      });
    } catch (e) {
      record('market-data', `promote/${id}`, 'fail', `promotion threw: ${e.message}`);
      continue;
    }

    // The load-bearing assertion of §4: never user_input.
    if (promoted.source !== 'market_data_accepted') {
      record('market-data', `promote/${id}`, 'fail', `source ${promoted.source}, expected market_data_accepted`);
      continue;
    }
    if (promoted.market_data_ref.document_id !== doc.document_id ||
        promoted.market_data_ref.as_of !== doc.as_of ||
        promoted.market_data_ref.digest !== testCase.digest) {
      record('market-data', `promote/${id}`, 'fail', 'market_data_ref does not name the observation set, vintage, and digest');
      continue;
    }
    if (expected.confidence !== undefined && promoted.confidence !== expected.confidence) {
      record('market-data', `promote/${id}`, 'fail', `confidence ${promoted.confidence}, expected ${expected.confidence} (promotion must not upgrade it)`);
      continue;
    }
    record('market-data', `promote/${id}`, 'pass');

    // A promoted field leaves the gap ranking while keeping its origin tag.
    if (expected.resolves_from_document) {
      const deal = parseUWFile(readFileSync(join(dir, 'deal-after-promotion.uwx.md'), 'utf8'));
      const resolved = resolveValue(testCase.field_path, deal);
      const ok = resolved.source === 'market_data_accepted' && resolved.step === 'user_input';
      record('market-data', `promote/${id} [resolves as input of record]`, ok ? 'pass' : 'fail',
        ok ? 'market_data_accepted @ user_input' : `got ${resolved.source} @ ${resolved.step}`);
    }
  }
}

// ─── Modules suite ───────────────────────────────────────────────────────────
//
// Two assertions per fixture:
//
//   1. the loader's verdict matches the fixture's declared expectation, and for
//      reject fixtures every listed PROTO-MOD code is actually emitted; and
//   2. the loader agrees with `spec/schemas/module-manifest.schema.json`.
//
// (2) is the drift guard. `@uwmd/core` cannot depend on a JSON Schema validator
// — the layering invariant admits only the Anthropic SDK — so the loader is
// hand-written and had silently diverged from the normative schema on seven of
// eight probes before this suite existed. ajv is a root devDependency and this
// runner is a root script, so the cross-check costs nothing at runtime.
//
// A reject fixture may declare `schema_divergence` when the loader is
// deliberately stricter than JSON Schema can express (requiring
// `deterministic: true`, parsing the safe-expression grammar). Those are the
// only permitted disagreements, and each one has to say why in the fixture.

const MODULES_DIR = join(CONFORMANCE_DIR, 'modules');

async function runModules() {
  if (!existsSync(MODULES_DIR)) {
    record('modules', '(none)', 'pass', 'no module fixtures');
    return;
  }

  const { default: Ajv2020 } = await import('ajv/dist/2020.js');
  const readSchema = (name) =>
    JSON.parse(readFileSync(join(ROOT, 'spec', 'schemas', name), 'utf8'));
  const ajv = new Ajv2020({ strict: false });
  // The manifest schema $refs the signature schema by absolute $id (RFC 0002),
  // so the referenced schema has to be registered before compiling — ajv will
  // not fetch it, and should not.
  ajv.addSchema(readSchema('module-signature.schema.json'));
  const schemaCheck = ajv.compile(readSchema('module-manifest.schema.json'));

  const readFixtures = (kind) => {
    const dir = join(MODULES_DIR, kind);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((f) => f.endsWith('.module.json'))
      .sort()
      .map((f) => ({
        id: basename(f, '.module.json'),
        manifest: JSON.parse(readFileSync(join(dir, f), 'utf8')),
        expectedPath: join(dir, `${basename(f, '.module.json')}.expected.json`),
      }));
  };

  const parity = (id, manifest, loaderOk, divergence) => {
    const schemaOk = schemaCheck(manifest);
    if (schemaOk === loaderOk) {
      record('modules', `${id} [schema-parity]`, 'pass');
    } else if (divergence && loaderOk === false && schemaOk === true) {
      record('modules', `${id} [schema-parity]`, 'pass', `declared divergence: ${divergence}`);
    } else {
      record(
        'modules',
        `${id} [schema-parity]`,
        'fail',
        `loader ${loaderOk ? 'accepts' : 'rejects'} but schema ${schemaOk ? 'accepts' : 'rejects'}` +
          `${schemaOk ? '' : ` (${(schemaCheck.errors ?? []).map((e) => `${e.instancePath} ${e.message}`).join('; ')})`}`,
      );
    }
  };

  // Accept fixtures load against the maximal host, so they assert manifest
  // validity rather than host capability. Tier gating has its own reject
  // fixture and unit tests.
  const MAX_HOST = { hostConformance: 'verifier' };

  for (const { id, manifest } of readFixtures('accept')) {
    let result;
    try {
      result = loadModuleManifest(manifest, MAX_HOST);
    } catch (e) {
      record('modules', `accept/${id}`, 'fail', `loader threw: ${e.message}`);
      continue;
    }
    if (result.ok) {
      record('modules', `accept/${id}`, 'pass');
    } else {
      record(
        'modules',
        `accept/${id}`,
        'fail',
        `expected acceptance, got: ${result.errors.map((e) => e.code).join(', ')}`,
      );
    }
    parity(`accept/${id}`, manifest, result.ok, null);
  }

  for (const { id, manifest, expectedPath } of readFixtures('reject')) {
    if (!existsSync(expectedPath)) {
      record('modules', `reject/${id}`, 'fail', 'missing .expected.json');
      continue;
    }
    const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
    // `host` states the loading host's claim when the refusal is about the host
    // (PROTO-MOD-029), not the manifest.
    let result;
    try {
      result = loadModuleManifest(manifest, expected.host ?? {});
    } catch (e) {
      record('modules', `reject/${id}`, 'fail', `loader threw instead of reporting: ${e.message}`);
      continue;
    }
    if (result.ok) {
      record('modules', `reject/${id}`, 'fail', 'expected refusal, manifest loaded');
    } else {
      const emitted = new Set(result.errors.map((e) => e.code));
      const missing = expected.expected_codes.filter((c) => !emitted.has(c));
      if (missing.length > 0) {
        record(
          'modules',
          `reject/${id}`,
          'fail',
          `refused, but without ${missing.join(', ')} (emitted ${[...emitted].join(', ')})`,
        );
      } else {
        record('modules', `reject/${id}`, 'pass', expected.expected_codes.join(', '));
      }
    }
    parity(`reject/${id}`, manifest, result.ok, expected.schema_divergence ?? null);
  }
}


/**
 * Builtin class controls (RFC 0080): every official class's standard section
 * contracts, calculations and verification rules, run on the core builtins.
 */
async function runBuiltinClassControls() {
  const dir = join(ROOT, 'conformance/builtin-classes');
  for (const id of readdirSync(dir).filter(name => statSync(join(dir, name)).isDirectory()).sort()) {
    const expected = JSON.parse(readFileSync(join(dir, id, 'expected.json'), 'utf8'));
    const parsed = parseUWFile(readFileSync(join(dir, id, 'deal.uwx.md'), 'utf8'));
    const computed = Object.fromEntries((getPackForAssetClass(parsed.frontmatter.asset_class)?.calculations ?? [])
      .map(c => { const result = evaluateCalc(c, { parsed, prior_results: {}, locale: 'en-US' }); return [c.id, result.value]; }));
    const codes = [...new Set(validateUWFile(parsed).issues.map(i => i.code))]
      .filter(code => /^CC-(?:DC|MH|HOSP)-/.test(code) || ['CLS-03', 'CLS-04', 'MOD-RULE-ERROR', 'MOD-CALC-ERROR'].includes(code)).sort();
    const problems = [];
    for (const [key, want] of Object.entries(expected.expected_calcs)) if (computed[key] !== want) problems.push(`${key}: ${computed[key]} != ${want}`);
    if (!isDeepStrictEqual(codes, [...new Set(expected.expected_codes)].sort())) problems.push(`codes ${codes} != ${expected.expected_codes}`);
    record('modules', `builtin/${id}`, problems.length ? 'fail' : 'pass', problems.join('; ') || undefined);
  }
}

/**
 * Registry declaration conflicts (protocol §VII.3).
 *
 * Each `registry/<scenario>/` holds two or more `<key>.module.json` files and
 * an `expected.json` listing cases; a case orders the modules by key. A case names a load `order` and expects
 * either a refusal (`expected_refusal`: the exact set of codes the registry
 * reports) or a loaded registry. A loaded registry asserts which module's
 * declaration is in effect (`expected_owners`), and may assert calc values in
 * evaluation order, view-model display names and the module findings for the
 * shared `registry/deal.uwx.md`. Every manifest must also load alone and
 * satisfy the normative schema, so a refusal can only come from the interaction.
 *
 * Ownership is read through the reference library's internal accessor
 * (`@uwmd/verify`'s `dist/modules.js`), because the protocol gives a view model no consumer
 * through which an override is otherwise observable. It is deliberately not
 * public API.
 */
async function runModuleRegistry() {
  const dir = join(MODULES_DIR, 'registry');
  if (!existsSync(dir)) return;
  const { declarationOwnersOf } = await import('../packages/uwmd-verify/dist/modules.js');

  const { default: Ajv2020 } = await import('ajv/dist/2020.js');
  const readSchema = (name) => JSON.parse(readFileSync(join(ROOT, 'spec', 'schemas', name), 'utf8'));
  const ajv = new Ajv2020({ strict: false });
  ajv.addSchema(readSchema('module-signature.schema.json'));
  const schemaCheck = ajv.compile(readSchema('module-manifest.schema.json'));
  const parsed = parseUWFile(readFileSync(join(dir, 'deal.uwx.md'), 'utf8'));
  const HOST = { hostConformance: 'verifier' };
  const sameSet = (got, want) => [...new Set(got)].sort().join(',') === [...new Set(want)].sort().join(',');

  const scenarios = readdirSync(dir)
    .filter((name) => statSync(join(dir, name)).isDirectory())
    .sort();
  for (const id of scenarios) {
    const scenarioDir = join(dir, id);
    const moduleFiles = readdirSync(scenarioDir).filter((name) => name.endsWith('.module.json')).sort();
    const expectedPath = join(scenarioDir, 'expected.json');
    if (moduleFiles.length < 2 || !existsSync(expectedPath)) {
      record('modules', `registry/${id}`, 'fail', 'scenario needs two or more <key>.module.json files and expected.json');
      continue;
    }
    const manifests = Object.fromEntries(
      moduleFiles.map((name) => [basename(name, '.module.json'), JSON.parse(readFileSync(join(scenarioDir, name), 'utf8'))]),
    );
    const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
    const problems = [];

    for (const [key, manifest] of Object.entries(manifests)) {
      if (!schemaCheck(manifest)) problems.push(`${key}.module.json fails the manifest schema`);
      // Alone, a dependent cannot load (its dependency is absent), so the
      // standalone check is structural: no code other than PROTO-MOD-027.
      const alone = loadModuleManifest(manifest, HOST);
      const stray = alone.errors.map((e) => e.code).filter((c) => c !== 'PROTO-MOD-027');
      if (stray.length) problems.push(`${key}.module.json does not load alone: ${stray.join(', ')}`);
    }

    for (const c of expected.cases ?? []) {
      const label = c.order.join('→');
      const unknown = c.order.filter((k) => !(k in manifests));
      if (unknown.length) {
        problems.push(`${label}: no module file for ${unknown.join(', ')}`);
        continue;
      }
      let registry;
      let refusal = null;
      try {
        registry = createModuleRegistry({ modules: c.order.map((k) => manifests[k]), ...HOST });
      } catch (e) {
        refusal = (e.errors ?? []).map((err) => err.code);
        if (!e.errors) problems.push(`${label}: threw ${e}`);
      }

      if (c.expected_refusal) {
        if (refusal === null) problems.push(`${label}: loaded, expected refusal [${c.expected_refusal.join(', ')}]`);
        else if (!sameSet(refusal, c.expected_refusal)) {
          problems.push(`${label}: refused with [${refusal.join(', ')}] != [${c.expected_refusal.join(', ')}]`);
        }
        continue;
      }
      if (refusal !== null) {
        problems.push(`${label}: refused with [${refusal.join(', ')}], expected to load`);
        continue;
      }

      for (const [namespace, owners] of Object.entries(c.expected_owners ?? {})) {
        for (const [declId, moduleId] of Object.entries(owners)) {
          const got = declarationOwnersOf?.(registry)?.[namespace]?.get(declId);
          if (got !== moduleId) problems.push(`${label}: ${namespace}.${declId} owned by ${got} != ${moduleId}`);
        }
      }
      for (const [sectionId, want] of Object.entries(c.expected_view_model_display_names ?? {})) {
        const owner = declarationOwnersOf?.(registry)?.view_models.get(sectionId);
        const got = registry.byId.get(owner)?.view_models?.find((v) => v.section_id === sectionId)?.display_name;
        if (got !== want) problems.push(`${label}: view model ${sectionId} display_name ${got} != ${want}`);
      }
      const outcomes = evaluateModuleCalculations(parsed, registry);
      if (c.expected_evaluation_order) {
        const got = outcomes.map(({ module_id, result }) => `${module_id}:${result.calc_id}`);
        if (got.join(',') !== c.expected_evaluation_order.join(',')) {
          problems.push(`${label}: evaluation order [${got.join(', ')}] != [${c.expected_evaluation_order.join(', ')}]`);
        }
      }
      const perId = new Map();
      for (const { result } of outcomes) perId.set(result.calc_id, (perId.get(result.calc_id) ?? 0) + 1);
      for (const [calcId, n] of perId) if (n > 1) problems.push(`${label}: ${calcId} evaluated ${n} times`);
      const computed = Object.fromEntries(outcomes.map(({ result }) => [result.calc_id, result.value]));
      for (const [calcId, want] of Object.entries(c.expected_calcs ?? {})) {
        if (computed[calcId] !== want) problems.push(`${label}: ${calcId} ${computed[calcId]} != ${want}`);
      }
      if (c.expected_codes) {
        const codes = validateAgainstModules(parsed, registry).map((i) => i.code);
        if (!sameSet(codes, c.expected_codes)) {
          problems.push(`${label}: codes [${codes.join(', ')}] != [${c.expected_codes.join(', ')}]`);
        }
      }
    }

    record('modules', `registry/${id}`, problems.length ? 'fail' : 'pass', problems.join('; ') || undefined);
  }
}

/**
 * Module-declared asset classes (RFC 0003, protocol §X.2).
 *
 * Three of the four scenarios are the SAME BYTES with a different host: module
 * loaded, module absent but the declaration known, and neither. The verdict
 * has to change because the *reader* changed, and never because the document
 * is ambiguous — that is the property that makes an open extension point safe,
 * and it is not observable from any one scenario alone.
 */
async function runAssetClasses() {
  const dir = join(MODULES_DIR, 'asset-classes');
  if (!existsSync(dir)) return;

  const scenarios = readdirSync(dir)
    .filter((name) => statSync(join(dir, name)).isDirectory())
    .sort();

  for (const id of scenarios) {
    const scenarioDir = join(dir, id);
    const dealPath = join(scenarioDir, 'deal.uwx.md');
    const modulePath = join(scenarioDir, 'module.json');
    const expectedPath = join(scenarioDir, 'expected.json');
    if (!existsSync(dealPath) || !existsSync(modulePath) || !existsSync(expectedPath)) {
      record('modules', `asset-classes/${id}`, 'fail', 'scenario needs deal.uwx.md, module.json and expected.json');
      continue;
    }
    const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
    const manifest = JSON.parse(readFileSync(modulePath, 'utf8'));
    const parsed = parseUWFile(readFileSync(dealPath, 'utf8'));
    const problems = [];

    // The manifest must load on its own before any scenario means anything.
    const loaded = loadModuleManifest(manifest, { hostConformance: 'verifier' });
    if (!loaded.ok) {
      record('modules', `asset-classes/${id}`, 'fail', `fixture module does not load: ${loaded.errors.map((e) => e.code).join(', ')}`);
      continue;
    }

    const registry = createModuleRegistry({
      modules: expected.load_module ? [manifest] : [],
      hostConformance: 'verifier',
    });
    const options = expected.known_declarations
      ? { knownDeclarations: manifest.declares_asset_classes }
      : {};

    const resolution = resolveAssetClass(parsed.frontmatter.asset_class, registry, options);
    if (resolution.status !== expected.expected_status) {
      problems.push(`status ${resolution.status} != ${expected.expected_status}`);
    }
    if (expected.expected_kind && resolution.kind !== expected.expected_kind) {
      problems.push(`kind ${resolution.kind} != ${expected.expected_kind}`);
    }
    if (expected.expected_display_name && resolution.declaration?.display_name !== expected.expected_display_name) {
      problems.push(`display_name ${resolution.declaration?.display_name} != ${expected.expected_display_name}`);
    }
    if (expected.expected_fallback && resolution.fallback !== expected.expected_fallback) {
      problems.push(`fallback ${resolution.fallback} != ${expected.expected_fallback}`);
    }
    if (expected.expected_issue_code && resolution.issue?.code !== expected.expected_issue_code) {
      problems.push(`issue ${resolution.issue?.code} != ${expected.expected_issue_code}`);
    }

    // Validation is host-independent by construction — it never consults a
    // registry — so its codes are asserted once, not per scenario.
    const codes = validateUWFile(parsed)
      .issues.map((i) => i.code)
      .filter((c) => c.startsWith('INVALID-ASSET-CLASS') || c === 'MOD-DEPENDENCY-UNDECLARED')
      .sort();
    const wanted = [...expected.expected_validation_codes].sort();
    if (codes.join(',') !== wanted.join(',')) {
      problems.push(`validation [${codes.join(', ')}] != [${wanted.join(', ')}]`);
    }

    record('modules', `asset-classes/${id}`, problems.length ? 'fail' : 'pass', problems.join('; ') || undefined);
  }

  // Cross-scenario invariant, asserted without a baseline: the three scenarios
  // that share a document must share its bytes. If someone "fixes" a failing
  // scenario by editing its deal file, the whole demonstration is void.
  const bytes = ['01-module-loaded', '02-fallback-degraded', '03-unresolved']
    .map((s) => join(dir, s, 'deal.uwx.md'))
    .filter((p) => existsSync(p))
    .map((p) => readFileSync(p, 'utf8'));
  if (bytes.length === 3) {
    const identical = bytes.every((b) => b === bytes[0]);
    record(
      'modules',
      'asset-classes/same-document-across-hosts',
      identical ? 'pass' : 'fail',
      identical ? undefined : 'the three resolution scenarios no longer share one document',
    );
  }
}


// ─── Packages suite (RFC 0018) ───────────────────────────────────────────────
//
// Manifest fixtures checked against the validator AND the normative schema, on
// the same reasoning as the modules suite: `@uwmd/core` cannot carry a JSON
// Schema validator, so the hand-written one needs an external referee.
//
// Parity here is asserted in ONE direction. The schema is deliberately more
// permissive — it cannot express dangling-link or wrong-layer rules — so the
// invariant is: anything the validator accepts, the schema must also accept.

const PACKAGES_DIR = join(CONFORMANCE_DIR, 'packages');

async function runPackages() {
  if (!existsSync(PACKAGES_DIR)) {
    record('packages', '(none)', 'pass', 'no package fixtures');
    return;
  }
  const { default: Ajv2020 } = await import('ajv/dist/2020.js');
  const schema = JSON.parse(
    readFileSync(join(ROOT, 'spec', 'schemas', 'uw-deal-package-manifest.schema.json'), 'utf8'),
  );
  const schemaCheck = new Ajv2020({ strict: false }).compile(schema);

  const read = (kind) => {
    const dir = join(PACKAGES_DIR, kind);
    if (!existsSync(dir)) return [];
    return readdirSync(dir)
      .filter((f) => f.endsWith('.manifest.json'))
      .sort()
      .map((f) => {
        const id = basename(f, '.manifest.json');
        const expectedPath = join(dir, `${id}.expected.json`);
        return {
          id,
          manifest: JSON.parse(readFileSync(join(dir, f), 'utf8')),
          expected: existsSync(expectedPath) ? JSON.parse(readFileSync(expectedPath, 'utf8')) : null,
        };
      });
  };

  for (const { id, manifest } of read('accept')) {
    const errors = validateUWDealPackageManifest(manifest);
    if (errors.length === 0) {
      record('packages', `accept/${id}`, 'pass');
    } else {
      record('packages', `accept/${id}`, 'fail', `expected acceptance, got ${errors.map((e) => e.code).join(', ')}`);
    }
    if (errors.length === 0 && !schemaCheck(manifest)) {
      record('packages', `accept/${id} [schema]`, 'fail',
        (schemaCheck.errors ?? []).map((e) => `${e.instancePath} ${e.message}`).join('; '));
    } else {
      record('packages', `accept/${id} [schema]`, 'pass');
    }
  }

  for (const { id, manifest, expected } of read('reject')) {
    if (!expected) { record('packages', `reject/${id}`, 'fail', 'missing .expected.json'); continue; }
    const errors = validateUWDealPackageManifest(manifest);
    if (errors.length === 0) {
      record('packages', `reject/${id}`, 'fail', 'expected refusal, manifest validated');
      continue;
    }
    const emitted = new Set(errors.map((e) => e.code));
    const missing = expected.expected_codes.filter((c) => !emitted.has(c));
    if (missing.length > 0) {
      record('packages', `reject/${id}`, 'fail',
        `refused without ${missing.join(', ')} (got ${[...emitted].join(', ')})`);
    } else {
      record('packages', `reject/${id}`, 'pass', expected.expected_codes.join(', '));
    }
  }

  // Invariants, asserted without baselines so they bind any implementation.
  const encoder = new TextEncoder();
  const dealText = "---\nuw_version: \"3.0\"\ndeal_id: rt\n---\n";
  const pdf = new Uint8Array([0x25, 0x50, 0x44, 0x46, 0xff, 0xfe, 0x00, 0x80]);
  try {
    const manifest = {
      package_version: '1.0',
      package_id: 'pkg:roundtrip:1',
      members: [
        { id: 'deal:rt', path: 'records/rt.uwx.md', role: 'underwriting',
          media_type: 'text/vnd.uwmd.extended+markdown',
          sha256: `sha256:${await sha256BytesHex(encoder.encode(dealText))}` },
        { id: 'src:rt', path: 'sources/rt.pdf', role: 'source_evidence',
          media_type: 'application/pdf',
          sha256: `sha256:${await sha256BytesHex(pdf)}` },
      ],
      links: [{ type: 'abstracts', from: 'deal:rt', to: 'src:rt' }],
    };
    const payloads = { 'records/rt.uwx.md': encoder.encode(dealText), 'sources/rt.pdf': pdf };

    const a = await encodeUWDealPackageZip({ manifest, payloads });
    const b = await encodeUWDealPackageZip({ manifest, payloads });
    const identical = a.length === b.length && a.every((v, i) => v === b[i]);
    record('packages', 'invariant/deterministic-encoding', identical ? 'pass' : 'fail',
      identical ? undefined : 'two encodings of one package differ');

    const decoded = decodeUWDealPackageZip(a);
    const back = decoded.payloads['sources/rt.pdf'];
    const binaryOk = back.length === pdf.length && back.every((v, i) => v === pdf[i]);
    record('packages', 'invariant/binary-roundtrip', binaryOk ? 'pass' : 'fail',
      binaryOk ? 'high bytes preserved' : 'binary member corrupted');

    const verified = await verifyUWDealPackage(decoded);
    record('packages', 'invariant/verify-clean', verified.status === 'verified' ? 'pass' : 'fail', verified.status);

    decoded.payloads['records/rt.uwx.md'] = encoder.encode('tampered\n');
    const tampered = await verifyUWDealPackage(decoded);
    record('packages', 'invariant/verify-tampered', tampered.status === 'failed' ? 'pass' : 'fail', tampered.status);

    const ctx = projectUWDealPackageContext(manifest, {
      contents: { 'deal:rt': dealText, 'src:rt': 'MUST NOT APPEAR' },
    });
    const clean = !JSON.stringify(ctx).includes('MUST NOT APPEAR') && ctx.contents['src:rt'] === undefined;
    record('packages', 'invariant/context-omits-source-bytes', clean ? 'pass' : 'fail',
      clean ? 'source evidence described, never embedded' : 'source bytes leaked into the context view');

    const ctxErrors = validateUWDealPackageContext(ctx);
    record('packages', 'invariant/context-valid', ctxErrors.length === 0 ? 'pass' : 'fail',
      ctxErrors.map((e) => e.code).join(', '));

    const edges = projectPackageLinksToEntityEdges(manifest);
    record('packages', 'invariant/no-member-only-projection', edges.length === 0 ? 'pass' : 'fail',
      edges.length === 0 ? 'abstracts correctly has no entity-layer meaning' : 'member-only type projected');
  } catch (e) {
    record('packages', 'invariant/(setup)', 'fail', e.message);
  }
}

// ─── Composition (RFC 0021) ──────────────────────────────────────────────────
// I-1 is the assertion this suite exists to prove: an externalized record and
// its inline twin must produce identical canonical forms and identical semantic
// digests. Everything else here guards a way that can silently stop being true.

const COMPOSITION_DIR = join(CONFORMANCE_DIR, 'composition');

function compositionScenarios(kind) {
  const dir = join(COMPOSITION_DIR, kind);
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => ({ id: e.name, dir: join(dir, e.name) }))
    .sort((a, b) => a.id.localeCompare(b.id));
}

/**
 * Load a scenario's fragments. Returns `{ parts }` or `{ error }` — a fragment
 * that refuses to parse is a result, not a crash: several reject fixtures are
 * refused at exactly this point.
 */
function loadParts(dir) {
  const partsDir = join(dir, 'parts');
  const parts = new Map();
  if (!existsSync(partsDir)) return { parts };
  for (const file of readdirSync(partsDir).filter((f) => f.endsWith('.uwpart.md')).sort()) {
    const path = join(partsDir, file);
    try {
      const part = parseUWPart(parseUWFile(readFileSync(path, 'utf8'), { filename: path }), { filename: file });
      parts.set(part.part_id, part);
    } catch (e) {
      return { parts, error: e };
    }
  }
  return { parts };
}

// ─── Standalone document kit (RFC 0048) ─────────────────────────────────────
// These fixtures are adoption examples, but the boundaries they demonstrate
// are normative: standalone profiles must parse, fragments must remain
// independently addressable, package bytes must verify, and inline and
// externalized representations must retain the same semantic digest.

const STANDALONE_DIR = join(ROOT, 'examples', 'standalone');

async function runStandaloneKit(directory = STANDALONE_DIR, prefix = '', profilesDirectory = directory, withProfiles = true, sourceId = 'source:anchor-lease') {
  const emit = (scenario, status, message) => record('standalone', `${prefix}${scenario}`, status, message);
  if (!existsSync(directory)) {
    emit('(none)', 'pass', 'no standalone document kit');
    return;
  }

  const profileDocuments = [
    ['lease-abstract-v1', 'lease-abstract-v1.uwx.md'],
    ['source-note-v1', 'source-note-v1.uwx.md'],
    ['inline-deal', 'inline-deal.uwx.md'],
    ['externalized-deal', 'externalized-deal.uwx.md'],
  ];
  for (const [id, file] of (withProfiles ? profileDocuments : [])) {
    try {
      const parsed = parseUWFile(readFileSync(join(profilesDirectory, file), 'utf8'));
      const validation = validateUWFile(parsed);
      emit(`profiles/${id}`, validation.errors.length === 0 ? 'pass' : 'fail',
        validation.errors.map((e) => e.code).join(', ') || undefined);
    } catch (e) {
      emit(`profiles/${id}`, 'fail', e.message);
    }
  }

  try {
    const abstract = JSON.parse(readFileSync(join(directory, 'lease-abstract.json'), 'utf8'));
    const errors = validateLeaseAbstract(abstract);
    emit('lease-abstract/api-shape', errors.length === 0 ? 'pass' : 'fail',
      errors.map((e) => e.code).join(', ') || undefined);
  } catch (e) {
    emit('lease-abstract/api-shape', 'fail', e.message);
  }

  const { parts, error: partsError } = loadParts(directory);
  emit('fragments/standalone-parse', partsError || parts.size !== 5 ? 'fail' : 'pass',
    partsError ? partsError.message : parts.size !== 5 ? `parsed ${parts.size} fragments, expected 5` : undefined);

  try {
    const externalized = parseUWFile(readFileSync(join(directory, 'externalized-deal.uwx.md'), 'utf8'));
    const inline = parseUWFile(readFileSync(join(directory, 'inline-deal.uwx.md'), 'utf8'));
    const resolution = resolveComposition(externalized, { parts });
    const canonicalMatches = resolution.status === 'resolved'
      && canonicalizeUWEnvelope(toUWEnvelope(resolution.document)) === canonicalizeUWEnvelope(toUWEnvelope(inline));
    emit('composition/inline-external-canonical', canonicalMatches ? 'pass' : 'fail',
      canonicalMatches ? undefined : `resolution ${resolution.status}: ${issueCodes(resolution).join(', ')}`);
    if (canonicalMatches) {
      const [resolvedDigest, inlineDigest] = await Promise.all([
        computeEnvelopeDigest(toUWEnvelope(resolution.document)),
        computeEnvelopeDigest(toUWEnvelope(inline)),
      ]);
      emit('composition/inline-external-digest', resolvedDigest === inlineDigest ? 'pass' : 'fail',
        resolvedDigest === inlineDigest ? resolvedDigest : `${resolvedDigest} != ${inlineDigest}`);
    }
  } catch (e) {
    emit('composition/inline-external', 'fail', e.message);
  }

  try {
    const manifestPath = join(directory, 'package', 'manifest.json');
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const manifestErrors = validateUWDealPackageManifest(manifest);
    emit('package/manifest', manifestErrors.length === 0 ? 'pass' : 'fail',
      manifestErrors.map((e) => e.code).join(', ') || undefined);

    const payloads = Object.fromEntries(manifest.members.map((member) => [
      member.path,
      readFileSync(join(directory, 'package', member.path)),
    ]));
    const encoded = await encodeUWDealPackageZip({ manifest, payloads });
    const decoded = decodeUWDealPackageZip(encoded);
    const verification = await verifyUWDealPackage(decoded);
    emit('package/integrity', verification.errors.length === 0 ? 'pass' : 'fail',
      verification.errors.map((e) => e.code).join(', ') || verification.status);

    const context = projectUWDealPackageContext(decoded.manifest, {
      contents: Object.fromEntries(
        decoded.manifest.members
          .filter((member) => member.role !== 'source_evidence')
          .map((member) => [member.id, new TextDecoder().decode(decoded.payloads[member.path])]),
      ),
    });
    const contextErrors = validateUWDealPackageContext(context);
    const sourceOmitted = context.source_evidence?.[sourceId]?.status === 'not_transferred'
      && !JSON.stringify(context).includes('Example source-evidence stand-in');
    emit('package/context-boundary', contextErrors.length === 0 && sourceOmitted ? 'pass' : 'fail',
      contextErrors.map((e) => e.code).join(', ') || (sourceOmitted ? undefined : 'source evidence leaked into context'));
  } catch (e) {
    emit('package/integrity', 'fail', e.message);
  }
}

async function runStandalone() {
  const authored = join(STANDALONE_DIR, 'authored-2026-10-17');
  // Keep every original auxiliary assertion on the original bytes. Only the
  // four positive profile inputs move to newly authored replacement records.
  await runStandaloneKit(STANDALONE_DIR, '', authored);
  // Exercise the same fidelity/fragment/API/package predicates on the new kit.
  await runStandaloneKit(authored, 'authored/', authored, false, 'source:standalone:2026-10-17:anchor-lease');
}

const readCase = (dir, name) => JSON.parse(readFileSync(join(dir, name), 'utf8'));

/** Every issue code a resolution reported, for matching against a fixture. */
const issueCodes = (resolution) => resolution.issues.map((i) => i.code);

async function runComposition() {
  if (!existsSync(COMPOSITION_DIR)) {
    record('composition', '(none)', 'pass', 'no composition fixtures');
    return;
  }

  // ── resolve/ — I-1 itself ──────────────────────────────────────────────────
  for (const { id, dir } of compositionScenarios('resolve')) {
    const expected = readCase(dir, 'expected.json');
    const { parts, error } = loadParts(dir);
    if (error) {
      record('composition', `resolve/${id}`, 'fail', `fragment failed to parse: ${error.message}`);
      continue;
    }
    const parsed = parseUWFile(readFileSync(join(dir, 'record.uwx.md'), 'utf8'));
    const resolution = resolveComposition(parsed, { parts });

    if (resolution.status !== expected.status) {
      record('composition', `resolve/${id}`, 'fail', `status ${resolution.status}, expected ${expected.status}: ${issueCodes(resolution).join(', ')}`);
      continue;
    }
    if (expected.externalized && JSON.stringify(resolution.externalized) !== JSON.stringify(expected.externalized)) {
      record('composition', `resolve/${id}`, 'fail', `externalized ${JSON.stringify(resolution.externalized)}, expected ${JSON.stringify(expected.externalized)}`);
      continue;
    }

    if (expected.matches_inline) {
      const inline = parseUWFile(readFileSync(join(dir, 'inline.uwx.md'), 'utf8'));
      // Compared on the canonical form and the digest, never on source bytes:
      // source bytes differ by construction, and that is the point of I-1.
      const got = canonicalizeUWEnvelope(toUWEnvelope(resolution.document));
      const want = canonicalizeUWEnvelope(toUWEnvelope(inline));
      if (got !== want) {
        record('composition', `resolve/${id} [canonical]`, 'fail', 'resolved canonical form differs from the inline twin');
        continue;
      }
      record('composition', `resolve/${id} [canonical]`, 'pass');

      const gotDigest = await computeEnvelopeDigest(toUWEnvelope(resolution.document));
      const wantDigest = await computeEnvelopeDigest(toUWEnvelope(inline));
      if (gotDigest !== wantDigest) {
        record('composition', `resolve/${id} [digest]`, 'fail', `${gotDigest} != ${wantDigest}`);
        continue;
      }
      record('composition', `resolve/${id} [digest]`, 'pass');
    } else {
      record('composition', `resolve/${id}`, 'pass');
    }
  }

  // ── reject/ — one fixture per refusal ──────────────────────────────────────
  for (const { id, dir } of compositionScenarios('reject')) {
    const expected = readCase(dir, 'expected.json');
    const { parts, error } = loadParts(dir);

    // A fragment may be refused at parse time (malformed, section mismatch) or
    // the directive may be refused during resolution. Both are the same result.
    if (error) {
      if (error.code === expected.expected_code) {
        record('composition', `reject/${id}`, 'pass', error.code);
      } else {
        record('composition', `reject/${id}`, 'fail', `fragment threw ${error.code ?? error.message}, expected ${expected.expected_code}`);
      }
      continue;
    }

    const parsed = parseUWFile(readFileSync(join(dir, 'record.uwx.md'), 'utf8'));
    const resolution = resolveComposition(parsed, { parts });
    const codes = issueCodes(resolution);
    if (resolution.status === 'resolved') {
      record('composition', `reject/${id}`, 'fail', 'resolved where it must refuse');
    } else if (codes.includes(expected.expected_code)) {
      record('composition', `reject/${id}`, 'pass', expected.expected_code);
    } else {
      record('composition', `reject/${id}`, 'fail', `reported ${codes.join(', ') || '(none)'}, expected ${expected.expected_code}`);
    }
  }

  // ── unresolved/ — a missing part is never a smaller collection ─────────────
  for (const { id, dir } of compositionScenarios('unresolved')) {
    const expected = readCase(dir, 'expected.json');
    const { parts } = loadParts(dir);
    const parsed = parseUWFile(readFileSync(join(dir, 'record.uwx.md'), 'utf8'));
    const resolution = resolveComposition(parsed, { parts });

    if (resolution.status !== expected.status) {
      record('composition', `unresolved/${id}`, 'fail', `status ${resolution.status}, expected ${expected.status}`);
      continue;
    }
    if (!issueCodes(resolution).includes(expected.expected_code)) {
      record('composition', `unresolved/${id}`, 'fail', `reported ${issueCodes(resolution).join(', ')}, expected ${expected.expected_code}`);
      continue;
    }

    // The assertion that matters: the section must still be externalized, not
    // silently merged from the parts that happened to resolve.
    if (expected.section_remains_externalized) {
      const section = resolution.document.sections[expected.section_remains_externalized];
      const block = section && 'annotation' in section ? section : Object.values(section ?? {})[0];
      const stillExternal = Boolean(block?.content?.external);
      if (!stillExternal) {
        record('composition', `unresolved/${id}`, 'fail', 'section was partially merged — under-resolution must never produce a smaller collection');
        continue;
      }
    }
    record('composition', `unresolved/${id}`, 'pass', expected.expected_code);
  }

  // ── composite/ — graph shape, bounds, staleness ────────────────────────────
  for (const { id, dir } of compositionScenarios('composite')) {
    const testCase = readCase(dir, 'case.json');
    const expected = readCase(dir, 'expected.json');
    const resolution = resolveComposite({
      members: testCase.members,
      links: testCase.links,
      ...(testCase.maxDepth ? { maxDepth: testCase.maxDepth } : {}),
      ...(testCase.maxMembers ? { maxMembers: testCase.maxMembers } : {}),
      ...(testCase.recordedDigests ? { recordedDigests: new Map(Object.entries(testCase.recordedDigests)) } : {}),
      ...(testCase.actualDigests ? { actualDigests: new Map(Object.entries(testCase.actualDigests)) } : {}),
    });

    if (resolution.status !== expected.status) {
      record('composition', `composite/${id}`, 'fail', `status ${resolution.status}, expected ${expected.status}: ${issueCodes(resolution).join(', ')}`);
      continue;
    }
    if (expected.expected_code && !issueCodes(resolution).includes(expected.expected_code)) {
      record('composition', `composite/${id}`, 'fail', `reported ${issueCodes(resolution).join(', ') || '(none)'}, expected ${expected.expected_code}`);
      continue;
    }
    if (expected.depth !== undefined && resolution.depth !== expected.depth) {
      record('composition', `composite/${id}`, 'fail', `depth ${resolution.depth}, expected ${expected.depth}`);
      continue;
    }
    if (expected.member_count !== undefined && resolution.member_count !== expected.member_count) {
      record('composition', `composite/${id}`, 'fail', `member_count ${resolution.member_count}, expected ${expected.member_count}`);
      continue;
    }
    if (expected.order_leaves_first) {
      // A parent's digest is a function of its children's, so every child must
      // appear before any parent that names it.
      const position = new Map(resolution.order.map((memberId, i) => [memberId, i]));
      const violation = testCase.links.find((l) => position.get(l.from) > position.get(l.to));
      if (violation) {
        record('composition', `composite/${id}`, 'fail', `child '${violation.from}' ordered after parent '${violation.to}'`);
        continue;
      }
    }
    if (expected.stale) {
      const got = resolution.stale.map((s) => `${s.parent}::${s.child}`).sort();
      const want = expected.stale.map((s) => `${s.parent}::${s.child}`).sort();
      if (JSON.stringify(got) !== JSON.stringify(want)) {
        record('composition', `composite/${id}`, 'fail', `stale ${JSON.stringify(got)}, expected ${JSON.stringify(want)}`);
        continue;
      }
    }
    record('composition', `composite/${id}`, 'pass', expected.expected_code ?? expected.status);
  }

  // ── inherit/ — nearest ancestor wins; equidistant is an error ──────────────
  for (const { id, dir } of compositionScenarios('inherit')) {
    const testCase = readCase(dir, 'case.json');
    const expected = readCase(dir, 'expected.json');
    try {
      const selected = selectInheritedAssumption(testCase.field_path, testCase.inherited);
      if (expected.expected_error) {
        record('composition', `inherit/${id}`, 'fail', `selected ${selected?.document_id ?? 'null'} where it must refuse`);
        continue;
      }
      if (selected?.document_id !== expected.document_id) {
        record('composition', `inherit/${id}`, 'fail', `selected ${selected?.document_id ?? 'null'}, expected ${expected.document_id}`);
        continue;
      }
      if (expected.distance !== undefined && selected.distance !== expected.distance) {
        record('composition', `inherit/${id}`, 'fail', `distance ${selected.distance}, expected ${expected.distance}`);
        continue;
      }
      if (expected.value !== undefined && selected.values[testCase.field_path] !== expected.value) {
        record('composition', `inherit/${id}`, 'fail', `value ${selected.values[testCase.field_path]}, expected ${expected.value}`);
        continue;
      }
      record('composition', `inherit/${id}`, 'pass', `${selected.document_id} @ ${selected.distance}`);
    } catch (e) {
      if (expected.expected_error && e.constructor.name === expected.expected_error) {
        record('composition', `inherit/${id}`, 'pass', expected.expected_error);
      } else {
        record('composition', `inherit/${id}`, 'fail', `threw ${e.constructor.name}: ${e.message}`);
      }
    }
  }

  // ── rollup/ — two-stage verification ───────────────────────────────────────
  for (const { id, dir } of compositionScenarios('rollup')) {
    const testCase = readCase(dir, 'case.json');
    const expected = readCase(dir, 'expected.json');
    const verification = verifyRollup(testCase.aggregates, testCase.members);

    if (verification.verdict !== expected.verdict) {
      record('composition', `rollup/${id}`, 'fail', `verdict ${verification.verdict}, expected ${expected.verdict}`);
      continue;
    }
    if (expected.expected_code && !verification.issues.some((i) => i.code === expected.expected_code)) {
      record('composition', `rollup/${id}`, 'fail', `issues ${verification.issues.map((i) => i.code).join(', ') || '(none)'}, expected ${expected.expected_code}`);
      continue;
    }
    if (expected.decided_before_arithmetic) {
      // A total over a child that failed its own receipt must not be reported
      // as agreeing, even when the numbers happen to add up.
      const arithmetic = verification.aggregates.some((a) => a.recomputed !== null);
      if (arithmetic) {
        record('composition', `rollup/${id}`, 'fail', 'aggregates were recomputed despite a failed child');
        continue;
      }
    }
    record('composition', `rollup/${id}`, 'pass', expected.verdict);
  }

  // ── lite-projection/ — §3: the projection names what it could not see ──────
  for (const { id, dir } of compositionScenarios('lite-projection')) {
    const expected = readCase(dir, 'expected.json');
    const scenario = `lite-projection/${id}`;
    const projection = projectUWEnvelopeToLite(
      toUWEnvelope(parseUWFile(readFileSync(join(dir, 'record.uwx.md'), 'utf8'))),
    );
    const report = projection.report;

    if (JSON.stringify(report.externalized_sections) !== JSON.stringify(expected.externalized_sections)) {
      record('composition', scenario, 'fail', `externalized_sections ${JSON.stringify(report.externalized_sections)}, expected ${JSON.stringify(expected.externalized_sections)}`);
      continue;
    }
    if (expected.lossy !== undefined && report.lossy !== expected.lossy) {
      record('composition', scenario, 'fail', `lossy ${report.lossy}, expected ${expected.lossy}`);
      continue;
    }

    // The regression this suite exists to hold: the directive's own keys must
    // never stand in for the contents they point at. Reporting `external.parts`
    // as omitted data made an externalized record look *less* lossy than its
    // inline twin.
    if (expected.omits_no_directive_paths) {
      const leaked = report.omitted_paths.filter((p) => p.includes('.external.'));
      if (leaked.length > 0) {
        record('composition', scenario, 'fail', `directive keys leaked into omitted_paths: ${leaked.join(', ')}`);
        continue;
      }
    }

    // I-1, one layer up: externalization is packaging, so the projected Lite
    // document is unchanged by it. Only the report may differ.
    if (expected.matches_inline_projection) {
      const inline = projectUWEnvelopeToLite(
        toUWEnvelope(parseUWFile(readFileSync(join(dir, 'inline.uwx.md'), 'utf8'))),
      );
      if (projection.content !== inline.content) {
        record('composition', `${scenario} [content]`, 'fail', 'projected Lite document differs from the inline twin');
        continue;
      }
      record('composition', `${scenario} [content]`, 'pass');
    }
    record('composition', scenario, 'pass', report.externalized_sections.join(', '));
  }
}

// ─── Capital stack (RFC 0026) ────────────────────────────────────────────────
//
// Scenario kind is dispatched by the files a directory carries, not by its id:
//   case.json + expected.json ("verdict")      → verifyCapitalStack three-state
//   case.json with "variants"                  → the pref cash-vs-accrued contrast
//   agree.uwx.md + mismatch.uwx.md               → generalized CC-03, both directions
//   deal.uwx.md + expected.json                 → validator refusal (typed codes)
//   deal.uwx.md + expected-metrics.json         → the no-stack single-loan pin

// ─── RFC 0053 tax abatements and reassessment basis ──────────────────────────
// Each case pins the exact set of TAX-* codes a document emits. Unrelated
// validator output is filtered out, so a fixture asserts its own contract only.

const LEASE_DIR = join(CONFORMANCE_DIR, 'lease');

// RFC 0055 commercial lease clauses. Same contract as the tax tier: each case
// pins the exact set of LSE-* codes a document emits.
async function runLease() {
  if (!existsSync(LEASE_DIR)) {
    record('lease', '(none)', 'pass', 'no lease fixtures');
    return;
  }
  for (const entry of readdirSync(LEASE_DIR, { withFileTypes: true }).filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const dir = join(LEASE_DIR, entry.name);
    try {
      const expected = readCase(dir, 'expected.json');
      const parsed = parseUWFile(readFileSync(join(dir, 'deal.uwx.md'), 'utf8'));
      const got = validateUWFile(parsed).issues
        .filter((i) => i.code.startsWith('LSE-'))
        .map((i) => i.code)
        .sort();
      const want = [...(expected.codes ?? [])].sort();
      if (JSON.stringify(got) !== JSON.stringify(want)) {
        record('lease', entry.name, 'fail', `emitted [${got.join(', ')}], expected [${want.join(', ')}]`);
        continue;
      }
      record('lease', entry.name, 'pass', want.length ? want.join(', ') : 'clean');
    } catch (error) {
      record('lease', entry.name, 'fail', error.message);
    }
  }
}

const RECOVERIES_DIR = join(CONFORMANCE_DIR, 'recoveries');

// RFC 0058 expense recoveries and the CAM true-up. Its own tier rather than a
// guest in `lease`: that suite pins LSE-* exactly, so a REC-* code emitted
// there would be filtered out and a broken fixture would read as passing.
// RFC0097 tests the actual filesystem CLI adapter, not a second validator.
async function runInstitutionConfig() {
  const base = join(CONFORMANCE_DIR, 'institution-config');
  const { default: Ajv2020 } = await import('ajv/dist/2020.js');
  const admitError = new Ajv2020({ strict: true, validateFormats: false }).compile(
    JSON.parse(readFileSync(join(ROOT, 'spec/schemas/protocol-error.schema.json'), 'utf8')));
  // Each case is one real CLI process; several run at once, reported in name order.
  const entries = readdirSync(base, { withFileTypes: true }).filter(e => e.isDirectory()).sort((a,b) => a.name.localeCompare(b.name));
  const outcomes = await mapLimit(entries, processLimit(), async (entry) => {
    const dir = join(base, entry.name);
    try {
      const descriptor = readCase(dir, 'case.json');
      const expected = readCase(dir, descriptor.expect.file);
      const args = descriptor.args.map(arg => {
        const candidate = resolve(dir, arg);
        return existsSync(candidate) && statSync(candidate).isFile() ? candidate : arg;
      });
      const inputs = [join(dir, 'case.json'), join(dir, descriptor.expect.file),
        ...args.filter(arg => existsSync(arg) && statSync(arg).isFile()),
        ...(existsSync(join(dir, '.uw.institution.json')) ? [join(dir, '.uw.institution.json')] : [])];
      const hashes = inputs.map(path => createHash('sha256').update(readFileSync(path)).digest('hex'));
      const actualProcess = await runProcess(process.execPath, [join(ROOT, 'packages/uwmd-cli/bin/uwmd.mjs'), 'validate', ...args],
        { cwd: ROOT, timeout: 60_000 });
      if (actualProcess.error) throw actualProcess.error;
      if (actualProcess.status !== descriptor.expect.exit_code) throw new Error(`exit ${actualProcess.status}, expected ${descriptor.expect.exit_code}: ${actualProcess.stderr}`);
      const actual = JSON.parse(actualProcess.stdout);
      if (expected.error) {
        if (!deepEqual(Object.keys(actual), ['error']) || !admitError(actual.error)) throw new Error('Not an error-only ProtocolError response');
        for (const member of ['category', 'code', 'message', 'pointer']) {
          if (actual.error[member] !== expected.error[member]) throw new Error(`Error ${member} differs from the accepted contract`);
        }
      } else {
        if (actual.error || !Array.isArray(actual.issues) || !Array.isArray(actual.errors) || !Array.isArray(actual.warnings)) throw new Error('Expected an ordinary validation result');
        const seen = new Map(actual.issues.map(issue => [JSON.stringify([issue.code, issue.severity]), { code: issue.code, severity: issue.severity }]));
        const projected = { overall_status: actual.overall_status, issues: [...seen.values()].sort((a,b) => a.code.localeCompare(b.code) || a.severity.localeCompare(b.severity)), ...dealFlagPairs(actual) };
        if (!deepEqual(projected, expected)) throw new Error(`Validation projection differs: ${JSON.stringify(projected)}`);
      }
      if (!hashes.every((hash, i) => hash === createHash('sha256').update(readFileSync(inputs[i])).digest('hex'))) throw new Error('Source/config/case/expectation bytes changed');
      return ['pass', actual.error?.code ?? actual.overall_status];
    } catch (error) { return ['fail', error.message]; }
  });
  entries.forEach((entry, i) => record('institution-config', entry.name, ...outcomes[i]));
}

async function runRecoveries() {
  if (!existsSync(RECOVERIES_DIR)) {
    record('recoveries', '(none)', 'pass', 'no recovery fixtures');
    return;
  }
  for (const entry of readdirSync(RECOVERIES_DIR, { withFileTypes: true }).filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const dir = join(RECOVERIES_DIR, entry.name);
    try {
      const expected = readCase(dir, 'expected.json');
      const parsed = parseUWFile(readFileSync(join(dir, 'deal.uwx.md'), 'utf8'));
      const got = validateUWFile(parsed).issues
        .filter((i) => i.code.startsWith('REC-'))
        .map((i) => i.code)
        .sort();
      const want = [...(expected.codes ?? [])].sort();
      if (JSON.stringify(got) !== JSON.stringify(want)) {
        record('recoveries', entry.name, 'fail', `emitted [${got.join(', ')}], expected [${want.join(', ')}]`);
        continue;
      }
      record('recoveries', entry.name, 'pass', want.length ? want.join(', ') : 'clean');
    } catch (error) {
      record('recoveries', entry.name, 'fail', error.message);
    }
  }
}

const HEDGE_DIR = join(CONFORMANCE_DIR, 'hedge');

// RFC 0056 rate hedges and escrows. One tier for one contract: HDG-* is the
// instrument and ESC-* the cash lines that fund it, and ESC-04 ties them, so a
// case pins both families at once.
async function runHedge() {
  if (!existsSync(HEDGE_DIR)) {
    record('hedge', '(none)', 'pass', 'no hedge fixtures');
    return;
  }
  for (const entry of readdirSync(HEDGE_DIR, { withFileTypes: true }).filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const dir = join(HEDGE_DIR, entry.name);
    try {
      const expected = readCase(dir, 'expected.json');
      const parsed = parseUWFile(readFileSync(join(dir, 'deal.uwx.md'), 'utf8'));
      const got = validateUWFile(parsed).issues
        .filter((i) => i.code.startsWith('HDG-') || i.code.startsWith('ESC-'))
        .map((i) => i.code)
        .sort();
      const want = [...(expected.codes ?? [])].sort();
      if (JSON.stringify(got) !== JSON.stringify(want)) {
        record('hedge', entry.name, 'fail', `emitted [${got.join(', ')}], expected [${want.join(', ')}]`);
        continue;
      }
      if (expected.verification) {
        const result = await verifyReplacementFundingBindings(parsed);
        const projection = { state: result.state, ...('reason' in result ? { reason: result.reason } : {}), codes: result.issues.map(i => i.code) };
        if (JSON.stringify(projection) !== JSON.stringify(expected.verification)) {
          record('hedge', entry.name, 'fail', `binding verification ${JSON.stringify(projection)}`); continue;
        }
      }
      if (expected.structural_codes) {
        const result = await verifyReplacementFundingBindings(parsed);
        const gotStructure = ('structural_issues' in result ? result.structural_issues : []).map(i => i.code).sort();
        if (JSON.stringify(gotStructure) !== JSON.stringify(expected.structural_codes)) {
          record('hedge', entry.name, 'fail', `structural codes ${JSON.stringify(gotStructure)}`); continue;
        }
      }
      record('hedge', entry.name, 'pass', (want.length ? want.join(', ') : 'structurally clean')
        + (expected.verification ? `; binding ${expected.verification.state}` : ''));
    } catch (error) {
      record('hedge', entry.name, 'fail', error.message);
    }
  }
}

const CAPEX_DIR = join(CONFORMANCE_DIR, 'capex');

// RFC 0057 renovation draw and expense-targeted capex. Each case pins the exact
// set of CAPX-* codes a document emits.
async function runCapex() {
  if (!existsSync(CAPEX_DIR)) {
    record('capex', '(none)', 'pass', 'no capex fixtures');
    return;
  }
  for (const entry of readdirSync(CAPEX_DIR, { withFileTypes: true }).filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const dir = join(CAPEX_DIR, entry.name);
    try {
      const expected = readCase(dir, 'expected.json');
      const parsed = parseUWFile(readFileSync(join(dir, 'deal.uwx.md'), 'utf8'));
      const got = validateUWFile(parsed).issues
        .filter((i) => i.code.startsWith('CAPX-'))
        .map((i) => i.code)
        .sort();
      const want = [...(expected.codes ?? [])].sort();
      if (JSON.stringify(got) !== JSON.stringify(want)) {
        record('capex', entry.name, 'fail', `emitted [${got.join(', ')}], expected [${want.join(', ')}]`);
        continue;
      }
      record('capex', entry.name, 'pass', want.length ? want.join(', ') : 'clean');
    } catch (error) {
      record('capex', entry.name, 'fail', error.message);
    }
  }
}

const TAX_DIR = join(CONFORMANCE_DIR, 'tax');

async function runTax() {
  if (!existsSync(TAX_DIR)) {
    record('tax', '(none)', 'pass', 'no tax fixtures');
    return;
  }
  for (const entry of readdirSync(TAX_DIR, { withFileTypes: true }).filter((e) => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const dir = join(TAX_DIR, entry.name);
    try {
      const expected = readCase(dir, 'expected.json');
      const parsed = parseUWFile(readFileSync(join(dir, 'deal.uwx.md'), 'utf8'));
      const got = validateUWFile(parsed).issues
        .filter((i) => i.code.startsWith('TAX-'))
        .map((i) => i.code)
        .sort();
      const want = [...(expected.codes ?? [])].sort();
      if (JSON.stringify(got) !== JSON.stringify(want)) {
        record('tax', entry.name, 'fail', `emitted [${got.join(', ')}], expected [${want.join(', ')}]`);
        continue;
      }
      record('tax', entry.name, 'pass', want.length ? want.join(', ') : 'clean');
    } catch (error) {
      record('tax', entry.name, 'fail', error.message);
    }
  }
}

const CAPITAL_STACK_DIR = join(CONFORMANCE_DIR, 'capital-stack');

async function runCapitalStack() {
  if (!existsSync(CAPITAL_STACK_DIR)) {
    record('capital-stack', '(none)', 'pass', 'no capital-stack fixtures');
    return;
  }
  const scenarios = readdirSync(CAPITAL_STACK_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => ({ id: e.name, dir: join(CAPITAL_STACK_DIR, e.name) }))
    .sort((a, b) => a.id.localeCompare(b.id));

  const validatorCodes = (path) =>
    validateUWFile(parseUWFile(readFileSync(path, 'utf8'))).issues.map((i) => i.code);

  for (const { id, dir } of scenarios) {
    // ── The no-stack single-loan pin ─────────────────────────────────────────
    if (existsSync(join(dir, 'expected-metrics.json'))) {
      const expected = readCase(dir, 'expected-metrics.json');
      const parsed = parseUWFile(readFileSync(join(dir, 'deal.uwx.md'), 'utf8'));
      const codes = validateUWFile(parsed).issues.map((i) => i.code);
      const tripped = codes.filter((c) =>
        (expected.no_codes_with_prefix ?? []).some((p) => c.startsWith(p)));
      if (tripped.length) {
        record('capital-stack', id, 'fail', `stack rules fired on a stack-less document: ${tripped.join(', ')}`);
        continue;
      }
      const ctx = { parsed, prior_results: {}, locale: 'en-US' };
      let bad = null;
      for (const [metricId, want] of Object.entries(expected.metrics)) {
        const decl = (MULTIFAMILY_PACK.calculations ?? []).find((d) => d.id === metricId);
        const r = decl ? evaluateCalc(decl, ctx) : null;
        if (!decl || !r.ok || r.value !== want) {
          bad = `${metricId} = ${r?.ok ? r.value : 'error'}, pinned ${want}`;
          break;
        }
      }
      if (bad) {
        record('capital-stack', id, 'fail', `single-loan metric drifted: ${bad}`);
        continue;
      }
      record('capital-stack', id, 'pass', `${Object.keys(expected.metrics).length} metrics pinned`);
      continue;
    }

    // ── Generalized CC-03, both directions ───────────────────────────────────
    if (existsSync(join(dir, 'agree.uwx.md'))) {
      const expected = readCase(dir, 'expected.json');
      const agree = validatorCodes(join(dir, 'agree.uwx.md'));
      const mismatch = validatorCodes(join(dir, 'mismatch.uwx.md'));
      if (agree.length !== (expected.agree_codes ?? []).length ||
          !(expected.agree_codes ?? []).every((c) => agree.includes(c))) {
        record('capital-stack', id, 'fail', `agree document emitted [${agree.join(', ')}], expected [${(expected.agree_codes ?? []).join(', ')}]`);
        continue;
      }
      const missing = (expected.mismatch_codes ?? []).filter((c) => !mismatch.includes(c));
      if (missing.length) {
        record('capital-stack', id, 'fail', `mismatch document emitted [${mismatch.join(', ')}], missing ${missing.join(', ')}`);
        continue;
      }
      record('capital-stack', id, 'pass', `agree ${expected.agree_codes.join(', ') || 'clean'}, mismatch ${expected.mismatch_codes.join(', ')}`);
      continue;
    }

    // ── Validator refusal (typed codes on a full document) ───────────────────
    if (existsSync(join(dir, 'deal.uwx.md'))) {
      const expected = readCase(dir, 'expected.json');
      const codes = validatorCodes(join(dir, 'deal.uwx.md'));
      if (expected.cs_issues) {
        const actual = validateUWFile(parseUWFile(readFileSync(join(dir, 'deal.uwx.md'), 'utf8'))).issues
          .filter(i => i.code.startsWith('CS-')).map(({ code, severity, section, field }) => ({ code, severity, section, field }))
          .sort((a, b) => `${a.code}:${a.section}:${a.field}`.localeCompare(`${b.code}:${b.section}:${b.field}`));
        record('capital-stack', id, JSON.stringify(actual) === JSON.stringify(expected.cs_issues) ? 'pass' : 'fail', JSON.stringify(actual));
        continue;
      }
      const minOccurrences = expected.min_occurrences ?? 1;
      const short = (expected.expected_codes ?? []).filter(
        (c) => codes.filter((x) => x === c).length < minOccurrences);
      if (short.length) {
        record('capital-stack', id, 'fail', `emitted [${codes.join(', ')}], expected ${short.join(', ')} ×${minOccurrences}`);
        continue;
      }
      record('capital-stack', id, 'pass', expected.expected_codes.join(', '));
      continue;
    }

    const testCase = readCase(dir, 'case.json');
    const expected = readCase(dir, 'expected.json');

    // ── The pref cash-vs-accrued contrast ────────────────────────────────────
    if (testCase.variants) {
      const cash = verifyCapitalStack(testCase.variants.cash, testCase.context);
      const accrued = verifyCapitalStack(testCase.variants.accrued, testCase.context);
      if (cash.verdict !== expected.both_verdicts || accrued.verdict !== expected.both_verdicts) {
        record('capital-stack', id, 'fail', `verdicts ${cash.verdict}/${accrued.verdict}, expected both ${expected.both_verdicts}`);
        continue;
      }
      const sizingOf = (v, figId) => v.sizing.find((s) => s.id === figId);
      const blendedCash = sizingOf(cash, expected.blended_figure_id)?.recomputed;
      const blendedAccrued = sizingOf(accrued, expected.blended_figure_id)?.recomputed;
      if (expected.blended_direction === 'accrued_higher' && !(blendedAccrued > blendedCash)) {
        record('capital-stack', id, 'fail', `blended coverage ${blendedAccrued} (accrued) is not above ${blendedCash} (cash)`);
        continue;
      }
      const dyCash = sizingOf(cash, expected.debt_yield_figure_id)?.recomputed;
      const dyAccrued = sizingOf(accrued, expected.debt_yield_figure_id)?.recomputed;
      if (expected.debt_yield_equal && dyCash !== dyAccrued) {
        record('capital-stack', id, 'fail', `debt yield ${dyCash} (cash) != ${dyAccrued} (accrued); balance must count regardless of accrual`);
        continue;
      }
      record('capital-stack', id, 'pass', `blended ${blendedCash} → ${blendedAccrued}, debt yield stable`);
      continue;
    }

    // ── verifyCapitalStack three-state ───────────────────────────────────────
    const verification = verifyCapitalStack(testCase.stack, testCase.context);
    if (verification.verdict !== expected.verdict) {
      record('capital-stack', id, 'fail', `verdict ${verification.verdict}, expected ${expected.verdict}: ${verification.issues.map((i) => i.code).join(', ') || '(none)'}`);
      continue;
    }
    if (expected.expected_code && !verification.issues.some((i) => i.code === expected.expected_code)) {
      record('capital-stack', id, 'fail', `issues ${verification.issues.map((i) => i.code).join(', ') || '(none)'}, expected ${expected.expected_code}`);
      continue;
    }
    record('capital-stack', id, 'pass', expected.verdict);
  }
}

// ─── Lease-up schedule (RFC 0008) ────────────────────────────────────────────
//
// Scenario kind is dispatched by the files a directory carries:
//   case.json + expected.json ("verdict")  → verifyLeaseUpSchedule three-state
//   deal.uwx.md + expected.json             → validator codes and/or a full-document
//                                            verdict through leaseUpContext:
//       expected_codes[]        each must appear (× min_occurrences)
//       absent_code_prefixes[]  none may appear
//       verdict                 base/default variant verified end-to-end

const LEASE_UP_DIR = join(CONFORMANCE_DIR, 'lease-up');

async function runLeaseUp() {
  if (!existsSync(LEASE_UP_DIR)) {
    record('lease-up', '(none)', 'pass', 'no lease-up fixtures');
    return;
  }
  const scenarios = readdirSync(LEASE_UP_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => ({ id: e.name, dir: join(LEASE_UP_DIR, e.name) }))
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const { id, dir } of scenarios) {
    const expected = readCase(dir, 'expected.json');

    // ── Full document: validator codes and/or an end-to-end verdict ──────────
    if (existsSync(join(dir, 'deal.uwx.md'))) {
      const parsed = parseUWFile(readFileSync(join(dir, 'deal.uwx.md'), 'utf8'));
      const codes = validateUWFile(parsed).issues.map((i) => i.code);

      const minOccurrences = expected.min_occurrences ?? 1;
      const short = (expected.expected_codes ?? []).filter(
        (c) => codes.filter((x) => x === c).length < minOccurrences);
      if (short.length) {
        record('lease-up', id, 'fail', `emitted [${codes.join(', ')}], expected ${short.join(', ')} ×${minOccurrences}`);
        continue;
      }
      const tripped = codes.filter((c) =>
        (expected.absent_code_prefixes ?? []).some((p) => c.startsWith(p)));
      if (tripped.length) {
        record('lease-up', id, 'fail', `forbidden codes emitted: ${tripped.join(', ')}`);
        continue;
      }
      if (expected.verdict) {
        const entry = parsed.sections['lease_up_schedule'];
        const block = entry && !('annotation' in entry) ? (entry['base'] ?? entry['default']) : entry;
        if (!block) {
          record('lease-up', id, 'fail', 'expected a verdict but the document has no lease_up_schedule base/default variant');
          continue;
        }
        const verification = verifyLeaseUpSchedule(block.content, leaseUpContext(parsed));
        if (verification.verdict !== expected.verdict) {
          record('lease-up', id, 'fail', `verdict ${verification.verdict}, expected ${expected.verdict}: ${verification.issues.map((i) => i.code).join(', ') || '(none)'}`);
          continue;
        }
      }
      record('lease-up', id, 'pass', [
        ...(expected.expected_codes ?? []),
        ...(expected.verdict ? [expected.verdict] : []),
      ].join(', ') || 'clean');
      continue;
    }

    // ── verifyLeaseUpSchedule three-state over a bare payload ────────────────
    const testCase = readCase(dir, 'case.json');
    const verification = verifyLeaseUpSchedule(testCase.schedule, testCase.context);
    if (verification.verdict !== expected.verdict) {
      record('lease-up', id, 'fail', `verdict ${verification.verdict}, expected ${expected.verdict}: ${verification.issues.map((i) => i.code).join(', ') || '(none)'}`);
      continue;
    }
    if (expected.expected_code && !verification.issues.some((i) => i.code === expected.expected_code)) {
      record('lease-up', id, 'fail', `issues ${verification.issues.map((i) => i.code).join(', ') || '(none)'}, expected ${expected.expected_code}`);
      continue;
    }
    record('lease-up', id, 'pass', expected.verdict);
  }
}


// ─── Cash-flow series (RFC 0034, Protocol §VIII.9) ───────────────────────────
//
// Three scenario kinds, dispatched by the files a directory carries:
//   case.json + expected.json               → verifyCashFlowSeries over a bare payload
//   deal.uwx.md + decl.json + expected.json → evaluateCashFlowMetrics over the doc
//   deal.uwx.md + expected.json             → validator codes and/or an end-to-end verdict

async function runPropertyCashFlowAssembly() {
  const root = join(CONFORMANCE_DIR, 'property-cash-flow-assembly');
  for (const entry of readdirSync(root, { withFileTypes: true }).filter(e => e.isDirectory())) {
    const dir = join(root, entry.name);
    const source = readFileSync(join(dir, 'deal.uwx.md'), 'utf8');
    const parsed = parseUWFile(source);
    const plan = readCase(dir, 'plan.json');
    const before = JSON.stringify([parsed, plan]);
    const expected = readCase(dir, 'expected.json');
    try {
      if (expected.absent_validation_codes) {
        const forbidden = validateUWFile(parsed).issues.filter(i => expected.absent_validation_codes.includes(i.code));
        if (forbidden.length) throw new Error(`Forbidden source validation codes: ${forbidden.map(i => i.code).join(', ')}`);
      }
      let result;
      try { result = await assemblePropertyCashFlows(parsed, plan); }
      catch (error) {
        if (!(error instanceof PropertyCashFlowAssemblyError) || !expected.error_code) throw error;
        if (error.proto.code !== expected.error_code || error.proto.reason !== expected.reason) throw new Error('Assembly refusal mismatch');
        if (expected.lease_up_verdict && error.proto.evidence?.lease_up?.evidence?.verification?.verdict !== expected.lease_up_verdict) throw new Error('Nested lease-up verdict mismatch');
        if (expected.pointer && error.proto.pointer !== expected.pointer) throw new Error(`Assembly refusal pointer mismatch: ${error.proto.pointer}`);
      }
      if (result) {
        if (expected.error_code) throw new Error('Expected assembly refusal');
        if (JSON.stringify(result.series.series.map(r => r.amount)) !== JSON.stringify(expected.amounts)) throw new Error('Assembly amount mismatch');
        if (JSON.stringify(result.series.series.map(r => r.date)) !== JSON.stringify(expected.dates)) throw new Error('Assembly date mismatch');
        if (result.source_envelope_digest !== await computeEnvelopeDigest(toUWEnvelope(parsed))) throw new Error('Assembly digest mismatch');
        if (result.coverage !== 'declared_complete' || 'stated_metrics' in result.series) throw new Error('Assembly scope mismatch');
        for (const [i, binding] of result.bindings.entries()) {
          if (binding.output_row_index !== i || binding.amount !== result.series.series[i].amount || binding.date !== result.series.series[i].date) throw new Error('Binding mismatch');
          if (!result.cells.some(c => c.output_rows?.includes(i))) throw new Error('Output row lacks coverage');
        }
        // RFC 0063: explicit plan echo, no new period/cell, source tie identities,
        // and pinned RFC 0034 outputs computed from the authored synthetic rows.
        if (JSON.stringify(result.plan) !== JSON.stringify(plan)) throw new Error('Plan snapshot mismatch');
        if (expected.cell_count && result.cells.length !== expected.cell_count) throw new Error('Coverage cell count mismatch');
        if (expected.source_periods && JSON.stringify([...new Set(result.cells.map(c => c.slot))]) !==
            JSON.stringify(['acquisition', ...expected.source_periods, 'disposition'])) throw new Error('Source period identity mismatch');
        if (expected.source_paths && JSON.stringify(result.bindings.map(b => b.source_path)) !== JSON.stringify(expected.source_paths))
          throw new Error('Source tie ordering mismatch');
        if (expected.metrics) {
          const metricDoc = parseUWFile([
            '---', "uw_version: \"3.0\"", 'currency_code: USD', '---', '',
            '```json uw:section=cash_flow_series variant=base', JSON.stringify(result.series), '```',
          ].join('\n'));
          const decls = ['xirr', 'xnpv', 'moic', 'total_net'].map(metric => ({ id: metric, metric, series_path: 'cash_flow_series', variant: 'base', ...(metric === 'xnpv' ? { rate: 0.08 } : {}) }));
          const metrics = evaluateCashFlowMetrics(decls, { parsed: metricDoc, prior_results: {}, locale: 'en-US' });
          if (JSON.stringify(metrics) !== JSON.stringify(expected.metrics)) throw new Error('Pinned dated metric mismatch');
        }
        // RFC 0052: named deductions and the verified net figure, when the case states them.
        if (JSON.stringify(result.sale_deductions ?? null) !== JSON.stringify(expected.sale_deductions ?? null))
          throw new Error('Sale deduction evidence mismatch');
        if (expected.net_sale_proceeds && JSON.stringify(result.net_sale_proceeds) !== JSON.stringify(expected.net_sale_proceeds))
          throw new Error('Net sale proceeds mismatch');
        if (!expected.net_sale_proceeds && result.net_sale_proceeds?.status !== 'not_stated')
          throw new Error('Unstated net sale proceeds must report not_stated');
      }
      if (JSON.stringify([parsed, plan]) !== before || readFileSync(join(dir, 'deal.uwx.md'), 'utf8') !== source) throw new Error('Assembly mutated its input');
      record('property-cash-flow-assembly', entry.name, 'pass');
    } catch (error) { record('property-cash-flow-assembly', entry.name, 'fail', error.message); }
  }
}

async function runLeaseUpProjection() {
  const root = join(CONFORMANCE_DIR, 'lease-up-projection');
  const cases = readdirSync(root, { withFileTypes: true }).filter(entry => entry.isDirectory());
  for (const entry of cases) {
    const dir = join(root, entry.name);
    const source = readFileSync(join(dir, 'deal.uwx.md'), 'utf8');
    const parsed = parseUWFile(source);
    const before = JSON.stringify(parsed);
    const plan = readCase(dir, 'plan.json');
    const expected = readCase(dir, 'expected.json');
    try {
      let result;
      try { result = await projectLeaseUpCashFlows(parsed, plan); }
      catch (error) {
        if (!(error instanceof LeaseUpCashFlowProjectionError) || !expected.error_code) throw error;
        if (error.proto.code !== expected.error_code) throw new Error('Refusal code mismatch');
        if (expected.verdict && error.proto.evidence?.verification?.verdict !== expected.verdict) throw new Error('Verifier verdict mismatch');
        if (expected.structure_code && !error.proto.evidence?.structure?.some(issue => issue.code === expected.structure_code)) throw new Error('Structural evidence mismatch');
      }
      if (result) {
        if (expected.error_code) throw new Error('Expected refusal, received projection');
        if (JSON.stringify(result.bindings.map(row => row.amount)) !== JSON.stringify(expected.amounts)) throw new Error('Amounts mismatch');
        if (JSON.stringify(result.bindings.map(row => row.date)) !== JSON.stringify(expected.dates)) throw new Error('Dates mismatch');
        if (result.source_variant !== expected.source_variant) throw new Error('Variant mismatch');
        if (result.source_envelope_digest !== await computeEnvelopeDigest(toUWEnvelope(parsed))) throw new Error('Source digest mismatch');
        if (result.series.label !== 'Lease-up receipts and TI/LC only' || 'stated_metrics' in result.series) throw new Error('Scope mismatch');
      }
      if (JSON.stringify(parsed) !== before || readFileSync(join(dir, 'deal.uwx.md'), 'utf8') !== source) throw new Error('Source mutated');
      record('lease-up-projection', entry.name, 'pass');
    } catch (error) { record('lease-up-projection', entry.name, 'fail', error.message); }
  }
}

const CASH_FLOW_DIR = join(CONFORMANCE_DIR, 'cash-flow');

async function runCashFlow() {
  if (!existsSync(CASH_FLOW_DIR)) {
    record('cash-flow', '(none)', 'pass', 'no cash-flow fixtures');
    return;
  }
  const scenarios = readdirSync(CASH_FLOW_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => ({ id: e.name, dir: join(CASH_FLOW_DIR, e.name) }))
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const { id, dir } of scenarios) {
    const expected = readCase(dir, 'expected.json');

    // ── Declaration evaluation over a full document ──────────────────────────
    if (existsSync(join(dir, 'decl.json'))) {
      const parsed = parseUWFile(readFileSync(join(dir, 'deal.uwx.md'), 'utf8'));
      const declCase = readCase(dir, 'decl.json');
      const ctx = {
        parsed,
        prior_results: {},
        ...(declCase.overrides ? { overrides: declCase.overrides } : {}),
        locale: 'en-US',
      };
      const results = evaluateCashFlowMetrics(declCase.decls, ctx);
      let bad = null;
      for (let i = 0; i < expected.results.length; i++) {
        const want = expected.results[i];
        const got = results[i];
        if (!got || got.calc_id !== want.calc_id || got.ok !== want.ok) {
          bad = `result ${i}: got ${got ? `${got.calc_id} ok=${got.ok}` : '(missing)'}, expected ${want.calc_id} ok=${want.ok}`;
          break;
        }
        if (want.ok && got.value !== want.value) {
          bad = `${want.calc_id}: value ${got.value}, expected ${want.value}`;
          break;
        }
        if (want.unit !== undefined && got.unit !== want.unit) { bad = `${want.calc_id}: unit ${got.unit}`; break; }
        if (want.round_to !== undefined && got.round_to !== want.round_to) { bad = `${want.calc_id}: round_to ${got.round_to}`; break; }
        if (!want.ok && got.error?.code !== want.error_code) {
          bad = `${want.calc_id}: error ${got.error?.code}, expected ${want.error_code}`;
          break;
        }
      }
      record('cash-flow', id, bad ? 'fail' : 'pass', bad ?? `${expected.results.length} decl result(s)`);
      continue;
    }

    // ── Full document: validator codes and/or an end-to-end verdict ──────────
    if (existsSync(join(dir, 'deal.uwx.md'))) {
      const parsed = parseUWFile(readFileSync(join(dir, 'deal.uwx.md'), 'utf8'));
      const before = JSON.stringify(parsed);
      const validation = validateUWFile(parsed);
      const codes = validation.issues.map((i) => i.code);
      if (expected.require_no_errors && validation.errors.length) {
        record('cash-flow', id, 'fail', `unexpected errors: ${validation.errors.map(i => i.code).join(', ')}`);
        continue;
      }
      const short = (expected.expected_codes ?? []).filter((c) => !codes.includes(c));
      if (short.length) {
        record('cash-flow', id, 'fail', `emitted [${codes.join(', ')}], expected ${short.join(', ')}`);
        continue;
      }
      const tripped = codes.filter((c) =>
        (expected.absent_code_prefixes ?? []).some((p) => c.startsWith(p)));
      if (tripped.length) {
        record('cash-flow', id, 'fail', `forbidden codes emitted: ${tripped.join(', ')}`);
        continue;
      }
      if (expected.verdict) {
        const entry = parsed.sections['cash_flow_series'];
        const block = entry && !('annotation' in entry) ? (entry['base'] ?? entry['default']) : entry;
        if (!block) {
          record('cash-flow', id, 'fail', 'expected a verdict but the document has no cash_flow_series base/default variant');
          continue;
        }
        const verification = verifyCashFlowSeries(block.content, parsed.frontmatter.currency_code);
        if (verification.verdict !== expected.verdict) {
          record('cash-flow', id, 'fail', `verdict ${verification.verdict}, expected ${expected.verdict}: ${verification.issues.map((i) => i.code).join(', ') || '(none)'}`);
          continue;
        }
      }
      // RFC 0062: validate and select against the SAME unmodified parsed document.
      let crossSurfaceFailure = null;
      for (const selector of expected.selectors ?? []) {
        const result = evaluateCalc({ id: 'same-document-selector', label: 'Selector',
          formula: selector.formula, deterministic: true }, { parsed, prior_results: {}, locale: 'en-US' });
        if (result.ok !== selector.ok || (selector.ok
          ? result.value !== selector.value : result.error?.code !== selector.error_code)) {
          crossSurfaceFailure = `selector ${selector.formula}: ${JSON.stringify(result)}`;
          break;
        }
      }
      if (expected.expected_series) {
        const entry = parsed.sections['cash_flow_series'];
        const block = entry && !('annotation' in entry) ? (entry['base'] ?? entry['default']) : entry;
        if (JSON.stringify(block?.content.series) !== JSON.stringify(expected.expected_series)) {
          crossSurfaceFailure = 'Cash-flow rows were not preserved separately in source order';
        }
      }
      if (JSON.stringify(parsed) !== before) crossSurfaceFailure = 'Validation/verification/selection mutated the source';
      record('cash-flow', id, crossSurfaceFailure ? 'fail' : 'pass', crossSurfaceFailure ?? ([
        ...(expected.expected_codes ?? []),
        ...(expected.verdict ? [expected.verdict] : []),
        ...(expected.selectors ? [`${expected.selectors.length} same-document selectors; source preserved`] : []),
      ].join(', ') || 'clean'));
      continue;
    }

    // ── verifyCashFlowSeries three-state over a bare payload ─────────────────
    const testCase = readCase(dir, 'case.json');
    const verification = verifyCashFlowSeries(testCase.series, testCase.currency_code);
    if (verification.verdict !== expected.verdict) {
      record('cash-flow', id, 'fail', `verdict ${verification.verdict}, expected ${expected.verdict}: ${verification.issues.map((i) => i.code).join(', ') || '(none)'}`);
      continue;
    }
    if (expected.expected_code && !verification.issues.some((i) => i.code === expected.expected_code)) {
      record('cash-flow', id, 'fail', `issues ${verification.issues.map((i) => i.code).join(', ') || '(none)'}, expected ${expected.expected_code}`);
      continue;
    }
    record('cash-flow', id, 'pass', expected.verdict);
  }
}



// ─── Distribution waterfall (RFC 0035, Protocol §VIII.10) ────────────────────
//
// Two scenario kinds, dispatched by the files a directory carries:
//   case.json + expected.json   → verifyWaterfall over a bare payload
//                                 ({waterfall, series}; series null = WF-02
//                                 reaching the verifier)
//   deal.uwx.md + expected.json → validator codes (WF-NN) end to end

const WATERFALL_DIR = join(CONFORMANCE_DIR, 'waterfall');

async function runWaterfall() {
  if (!existsSync(WATERFALL_DIR)) {
    record('waterfall', '(none)', 'pass', 'no waterfall fixtures');
    return;
  }
  const scenarios = readdirSync(WATERFALL_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => ({ id: e.name, dir: join(WATERFALL_DIR, e.name) }))
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const { id, dir } of scenarios) {
    const expected = readCase(dir, 'expected.json');

    // ── Full document: validator codes ───────────────────────────────────────
    if (existsSync(join(dir, 'deal.uwx.md'))) {
      const parsed = parseUWFile(readFileSync(join(dir, 'deal.uwx.md'), 'utf8'));
      const codes = validateUWFile(parsed).issues.map((i) => i.code);
      const short = (expected.expected_codes ?? []).filter((c) => !codes.includes(c));
      if (short.length) {
        record('waterfall', id, 'fail', `emitted [${codes.join(', ')}], expected ${short.join(', ')}`);
        continue;
      }
      const tripped = codes.filter((c) =>
        (expected.absent_code_prefixes ?? []).some((p) => c.startsWith(p)));
      if (tripped.length) {
        record('waterfall', id, 'fail', `forbidden codes emitted: ${tripped.join(', ')}`);
        continue;
      }
      record('waterfall', id, 'pass', (expected.expected_codes ?? []).join(', ') || 'clean');
      continue;
    }

    // ── verifyWaterfall three-state over a bare payload ──────────────────────
    const testCase = readCase(dir, 'case.json');
    const verification = verifyWaterfall(testCase.waterfall, testCase.series ?? null);
    if (verification.verdict !== expected.verdict) {
      record('waterfall', id, 'fail', `verdict ${verification.verdict}, expected ${expected.verdict}: ${verification.issues.map((i) => i.code).join(', ') || '(none)'}`);
      continue;
    }
    if (expected.expected_code && !verification.issues.some((i) => i.code === expected.expected_code)) {
      record('waterfall', id, 'fail', `issues ${verification.issues.map((i) => i.code).join(', ') || '(none)'}, expected ${expected.expected_code}`);
      continue;
    }
    record('waterfall', id, 'pass', expected.verdict);
  }
}

// ─── Portfolio & relationship profiles (RFC 0015, Protocol §XV) ──────────────
//
// Two scenario kinds, dispatched by the files a directory carries:
//   profile.json + expected.json          → validatePortfolioProfile (+ pins on
//                                           edge queries, uninterpreted types,
//                                           and unknown-field retention)
//   package-manifest.json + expected.json → the RFC 0018 projection bridge:
//                                           project → wrap → validate

const PORTFOLIO_DIR = join(CONFORMANCE_DIR, 'portfolio-relationships');

function portfolioDeepGet(obj, path) {
  let cursor = obj;
  for (const part of path.split('.')) {
    const m = /^([A-Za-z_][A-Za-z0-9_]*)((?:\[\d+\])*)$/.exec(part);
    if (!m || cursor == null) return undefined;
    cursor = cursor[m[1]];
    for (const idx of m[2].matchAll(/\[(\d+)\]/g)) {
      if (cursor == null) return undefined;
      cursor = cursor[Number(idx[1])];
    }
  }
  return cursor;
}

async function runPortfolioRelationships() {
  if (!existsSync(PORTFOLIO_DIR)) {
    record('portfolio-relationships', '(none)', 'pass', 'no portfolio fixtures');
    return;
  }
  const scenarios = readdirSync(PORTFOLIO_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => ({ id: e.name, dir: join(PORTFOLIO_DIR, e.name) }))
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const { id, dir } of scenarios) {
    const expected = readCase(dir, 'expected.json');

    // ── Projection bridge: package manifest → entity edges → profile ─────────
    if (existsSync(join(dir, 'package-manifest.json'))) {
      const manifest = readCase(dir, 'package-manifest.json');
      const projected = projectPackageLinksToEntityEdges(manifest);
      const edges = entityEdgesToPortfolioEdges(projected);
      if (expected.projected_edge_ids) {
        const ids = edges.map((e) => e.id);
        if (JSON.stringify(ids) !== JSON.stringify(expected.projected_edge_ids)) {
          record('portfolio-relationships', id, 'fail', `projected ids [${ids.join(', ')}], expected [${expected.projected_edge_ids.join(', ')}]`);
          continue;
        }
      }
      if (expected.projected_types) {
        const types = edges.map((e) => e.type);
        if (JSON.stringify(types) !== JSON.stringify(expected.projected_types)) {
          record('portfolio-relationships', id, 'fail', `projected types [${types.join(', ')}], expected [${expected.projected_types.join(', ')}]`);
          continue;
        }
      }
      // Wrap into a profile (endpoints become document entities) and validate.
      const endpoints = new Set(edges.flatMap((e) => [e.from, e.to]));
      const profile = {
        portfolio_version: '1.0',
        entities: [...endpoints].sort().map((eid) => ({ id: eid, type: 'document' })),
        edges,
      };
      const errors = validatePortfolioProfile(profile);
      const ok = errors.length === 0;
      if (ok !== expected.ok) {
        record('portfolio-relationships', id, 'fail', `profile validation ok=${ok}, expected ${expected.ok}: ${errors.map((e) => e.code).join(', ') || '(none)'}`);
        continue;
      }
      record('portfolio-relationships', id, 'pass', `${edges.length} projected edge(s) validate`);
      continue;
    }

    // ── Profile validation ───────────────────────────────────────────────────
    const profile = readCase(dir, 'profile.json');
    const errors = validatePortfolioProfile(profile);
    const ok = errors.length === 0;
    if (ok !== expected.ok) {
      record('portfolio-relationships', id, 'fail', `ok=${ok}, expected ${expected.ok}: ${errors.map((e) => e.code).join(', ') || '(none)'}`);
      continue;
    }
    const missing = (expected.expected_codes ?? []).filter((c) => !errors.some((e) => e.code === c));
    if (missing.length) {
      record('portfolio-relationships', id, 'fail', `emitted [${errors.map((e) => e.code).join(', ')}], expected ${missing.join(', ')}`);
      continue;
    }
    if (expected.uninterpreted) {
      const u = uninterpretedPortfolioTypes(profile);
      if (JSON.stringify(u) !== JSON.stringify(expected.uninterpreted)) {
        record('portfolio-relationships', id, 'fail', `uninterpreted ${JSON.stringify(u)}, expected ${JSON.stringify(expected.uninterpreted)}`);
        continue;
      }
    }
    if (expected.preserved_paths) {
      const gone = expected.preserved_paths.filter((path) => portfolioDeepGet(profile, path) === undefined);
      if (gone.length) {
        record('portfolio-relationships', id, 'fail', `extension field(s) not preserved: ${gone.join(', ')}`);
        continue;
      }
    }
    if (expected.edges_touching) {
      const around = getPortfolioRelationships(profile, expected.edges_touching.entity);
      if (around.length !== expected.edges_touching.count) {
        record('portfolio-relationships', id, 'fail', `${around.length} edge(s) touch ${expected.edges_touching.entity}, expected ${expected.edges_touching.count}`);
        continue;
      }
    }
    if (expected.edge_count !== undefined && getPortfolioRelationships(profile).length !== expected.edge_count) {
      record('portfolio-relationships', id, 'fail', `edge count ${getPortfolioRelationships(profile).length}, expected ${expected.edge_count}`);
      continue;
    }
    record('portfolio-relationships', id, 'pass', expected.ok
      ? 'valid'
      : (expected.expected_codes ?? []).join(', '));
  }
}

// ─── Display locales (RFC 0001, Protocol §III.1a) ────────────────────────────
//
// All scenarios share deal.uwx.md; the runner injects `locale: <tag>` into the
// frontmatter so canonical content is byte-identical across locales by
// construction. See conformance/locale/README.md for expected.json fields.

const LOCALE_DIR = join(CONFORMANCE_DIR, 'locale');

async function runLocale() {
  if (!existsSync(LOCALE_DIR)) {
    record('locale', '(none)', 'pass', 'no locale fixtures');
    return;
  }
  const base = readFileSync(join(LOCALE_DIR, 'deal.uwx.md'), 'utf8');
  const withLocale = (tag) =>
    tag === 'en-US' ? base : base.replace("uw_version: \"3.0\"", `uw_version: "3.0"\nlocale: ${tag}`);

  const scenarios = readdirSync(LOCALE_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory())
    .map((e) => ({ id: e.name, dir: join(LOCALE_DIR, e.name) }))
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const { id, dir } of scenarios) {
    const expected = readCase(dir, 'expected.json');

    // ── Calc invariance across every registered locale ───────────────────────
    if (expected.formula) {
      const parsed = parseUWFile(base);
      const decl = { id: 'loc-invariant', label: 'loc', formula: expected.formula, deterministic: true };
      const values = SUPPORTED_LOCALES.map((locale) => {
        const r = evaluateCalc(decl, { parsed, prior_results: {}, locale });
        return r.ok ? r.value : `error:${r.error?.code}`;
      });
      const distinct = [...new Set(values.map((v) => JSON.stringify(v)))];
      if (distinct.length !== 1 || values[0] !== expected.expected_value) {
        record('locale', id, 'fail', `values ${values.join(', ')}, expected all ${expected.expected_value}`);
        continue;
      }
      record('locale', id, 'pass', `${expected.expected_value} under ${SUPPORTED_LOCALES.length} locales`);
      continue;
    }

    // ── CSV byte identity across locales ─────────────────────────────────────
    if (expected.compare_locales) {
      const [a, b] = expected.compare_locales;
      const csvA = render(parseUWFile(withLocale(a)), { format: 'csv' }).content;
      const csvB = render(parseUWFile(withLocale(b)), { format: 'csv' }).content;
      if (csvA !== csvB) {
        record('locale', id, 'fail', `csv render differs between ${a} and ${b}`);
        continue;
      }
      record('locale', id, 'pass', `${a} ≡ ${b}`);
      continue;
    }

    const parsed = parseUWFile(withLocale(expected.locale));
    if (hasValidateCase('locale', id)) {
      recordValidationOnly('locale', id, join(dir, 'expected-validation.json'), parsed, expected.validator_codes ?? []);
    }

    // ── Unregistered locale: display refuses, machines keep working ──────────
    if (expected.render_refuses) {
      const codes = validateUWFile(parsed).issues.map((i) => i.code);
      const missing = (expected.validator_codes ?? []).filter((c) => !codes.includes(c));
      if (missing.length) {
        record('locale', id, 'fail', `validator missing ${missing.join(', ')}: emitted [${codes.join(', ')}]`);
        continue;
      }
      let threw = false;
      try { render(parsed, { format: 'summary' }); } catch { threw = true; }
      if (!threw) {
        record('locale', id, 'fail', 'summary render of an unregistered locale did not refuse');
        continue;
      }
      if (expected.machine_renders_work) {
        const json = render(parsed, { format: 'json' }).content;
        const csv = render(parsed, { format: 'csv' }).content;
        if (!json.length || !csv.length) {
          record('locale', id, 'fail', 'machine render produced no output');
          continue;
        }
      }
      record('locale', id, 'pass', `${(expected.validator_codes ?? []).join(', ')} + display refusal`);
      continue;
    }

    // ── Per-locale rendering pins ────────────────────────────────────────────
    const summary = render(parsed, { format: 'summary' }).content;
    const missing = (expected.summary_contains ?? []).filter((s) => !summary.includes(s));
    if (missing.length) {
      record('locale', id, 'fail', `summary lacks ${missing.map((m) => JSON.stringify(m)).join(', ')}`);
      continue;
    }
    record('locale', id, 'pass', (expected.summary_contains ?? []).join(' · '));
  }
}

// ─── Document currency identity (RFC 0046, Protocol §III.1b) ───────────────

const CURRENCY_DIR = join(CONFORMANCE_DIR, 'currency');

async function runCurrency() {
  if (!existsSync(CURRENCY_DIR)) {
    record('currency', '(none)', 'pass', 'no currency fixtures');
    return;
  }
  for (const entry of readdirSync(CURRENCY_DIR, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const id = entry.name;
    const dir = join(CURRENCY_DIR, id);
    const expected = readCase(dir, 'expected.json');
    const source = readFileSync(join(dir, 'deal.uwx.md'), 'utf8');
    let parsed;
    try { parsed = parseUWFile(source); } catch (e) {
      record('currency', id, 'fail', `parse threw: ${e.message}`);
      if (hasValidateCase('currency', id)) record('currency', `${id} [validate]`, 'fail', 'parse threw');
      continue;
    }
    if (hasValidateCase('currency', id)) {
      recordValidationOnly('currency', id, join(dir, 'expected-validation.json'), parsed, expected.validator_codes ?? []);
    }
    const codes = validateUWFile(parsed).issues.map((i) => i.code);
    const missing = (expected.validator_codes ?? []).filter((code) => !codes.includes(code));
    if (missing.length) {
      record('currency', id, 'fail', `validator missing ${missing.join(', ')}: emitted [${codes.join(', ')}]`);
      continue;
    }
    if (expected.summary_contains) {
      let summary;
      try { summary = render(parsed, { format: 'summary' }).content; } catch (e) {
        record('currency', id, 'fail', `summary refused: ${e.message}`);
        continue;
      }
      const absent = expected.summary_contains.filter((needle) => !summary.includes(needle));
      if (absent.length) {
        record('currency', id, 'fail', `summary lacks ${absent.map((s) => JSON.stringify(s)).join(', ')}`);
        continue;
      }
    }
    if (expected.render_refuses) {
      let refused = false;
      try { render(parsed, { format: 'summary' }); } catch { refused = true; }
      if (!refused) {
        record('currency', id, 'fail', 'summary render did not refuse');
        continue;
      }
    }
    record('currency', id, 'pass', expected.summary_contains?.join(' · ') ?? (expected.validator_codes ?? []).join(', '));
  }
}

// ─── Capability tokens (RFC 0011, Protocol §XIV) ─────────────────────────────
//
// Each scenario edits the shared deal.uwx.md under a token (generated by
// scripts/gen-capability-fixtures.mjs with the published TEST key), through
// the reference verifier over conformance/capability/keys/keystore.json.
//
//   <scenario>/expected.json:
//     op                default: section_supersede noi_model
//     source            default: agent/underwriter.inst-A (the tokens' sub)
//     no_token          true → the edit presents no token (08)
//     ok                whether the edit must apply
//     error_code        pinned refusal code when !ok
//     message_contains  substring of the refusal message (the typed reason)
//     notes_contains    substring of the new head's _meta.notes when ok (the jti)

const CAPABILITY_DIR = join(CONFORMANCE_DIR, 'capability');

async function runCapability() {
  if (!existsSync(CAPABILITY_DIR)) {
    record('capability', '(none)', 'pass', 'no capability fixtures');
    return;
  }
  let signing;
  try {
    signing = await import('@uwmd/signing');
  } catch {
    record('capability', 'suite', 'fail', '@uwmd/signing is not built — run npm run build first');
    return;
  }
  const store = await signing.loadKeyStoreFile(join(CAPABILITY_DIR, 'keys', 'keystore.json'));
  const capabilityVerifier = signing.createCapabilityVerifier(store);
  const fileContent = readFileSync(join(CAPABILITY_DIR, 'deal.uwx.md'), 'utf8');
  const parsed = parseUWFile(fileContent);

  const scenarios = readdirSync(CAPABILITY_DIR, { withFileTypes: true })
    .filter((e) => e.isDirectory() && e.name !== 'keys')
    .map((e) => ({ id: e.name, dir: join(CAPABILITY_DIR, e.name) }))
    .sort((a, b) => a.id.localeCompare(b.id));

  for (const { id, dir } of scenarios) {
    const expected = readCase(dir, 'expected.json');
    const op = expected.op ?? {
      kind: 'section_supersede',
      section_id: 'noi_model',
      content: { net_operating_income: 495000 },
      meta: {},
    };
    const ctx = {
      actor: 'conformance',
      source: expected.source ?? 'agent/underwriter.inst-A',
    };
    if (!expected.no_token) {
      ctx.capability_token = readFileSync(join(dir, 'token.jwt'), 'utf8').trim();
    }
    const result = await applyEditAsync(fileContent, parsed, op, ctx, undefined, { capabilityVerifier });

    if (result.ok !== expected.ok) {
      record('capability', id, 'fail', `ok ${result.ok}, expected ${expected.ok}: [${result.error?.code}] ${result.error?.message ?? ''}`);
      continue;
    }
    if (!expected.ok) {
      if (result.error?.code !== expected.error_code) {
        record('capability', id, 'fail', `error ${result.error?.code}, expected ${expected.error_code}`);
        continue;
      }
      if (expected.message_contains && !String(result.error?.message ?? '').includes(expected.message_contains)) {
        record('capability', id, 'fail', `message lacks "${expected.message_contains}": ${result.error?.message}`);
        continue;
      }
      record('capability', id, 'pass', `${expected.error_code} (${expected.message_contains ?? ''})`);
      continue;
    }
    if (expected.notes_contains) {
      const head = getSection(parseUWFile(result.content), op.section_id);
      const notes = head?.meta?.provenance?.notes ?? '';
      if (!String(notes).includes(expected.notes_contains)) {
        record('capability', id, 'fail', `notes "${notes}" lacks "${expected.notes_contains}"`);
        continue;
      }
    }
    record('capability', id, 'pass', expected.notes_contains ?? 'applied');
  }
}

// ─── Size intensives (RFC 0027, Protocol §XIII) ──────────────────────────────

const SIZE_INTENSIVE_DIR = join(CONFORMANCE_DIR, 'size-intensive');
const EXAMPLES_DIR = join(CONFORMANCE_DIR, '..', 'examples');

// csv cells contain quoted strings with embedded commas (deal names,
// addresses), so header-index lookups need a quote-aware split.
function splitCsvLine(line) {
  const cells = [];
  let cur = '';
  let quoted = false;
  for (const ch of line) {
    if (ch === '"') { quoted = !quoted; cur += ch; }
    else if (ch === ',' && !quoted) { cells.push(cur); cur = ''; }
    else cur += ch;
  }
  cells.push(cur);
  return cells;
}

async function runSizeIntensive() {
  if (!existsSync(SIZE_INTENSIVE_DIR)) {
    record('size-intensive', '(none)', 'pass', 'no size-intensive fixtures');
    return;
  }
  const parseExample = (name) => parseUWFile(readFileSync(join(EXAMPLES_DIR, name), 'utf8'));

  // ── 1. registry-covers-every-class — pins §XIII.1 / §XIII.2 / §XIII.3 ──────
  {
    const expected = readCase(join(SIZE_INTENSIVE_DIR, 'registry-covers-every-class'), 'expected.json');
    let bad = null;
    for (const [cls, primary] of Object.entries(expected.primaries)) {
      const entry = getSizeIntensive(cls);
      if (entry?.path !== primary) { bad = `${cls}: primary ${entry?.path ?? 'null'}, pinned ${primary}`; break; }
    }
    for (const cls of expected.no_primary) {
      if (!bad && getSizeIntensive(cls) !== null) bad = `${cls}: expected no primary size field`;
    }
    const extras = Object.keys(SIZE_INTENSIVES).filter((c) => !(c in expected.primaries));
    if (!bad && extras.length) bad = `registry carries unpinned classes: ${extras.join(', ')}`;
    record('size-intensive', 'registry-covers-every-class', bad ? 'fail' : 'pass',
      bad ?? `${Object.keys(expected.primaries).length} primaries + ${expected.no_primary.length} null pinned`);
  }

  // ── 2. pack-agreement — the registry may never drift from the packs ────────
  {
    let bad = null;
    for (const [cls, entry] of Object.entries(SIZE_INTENSIVES)) {
      const source = JSON.stringify(getPackForAssetClass(cls));
      if (!source.includes(`property.${entry.path}`)) {
        bad = `${cls}: pack never reads primary property.${entry.path}`; break;
      }
      const known = new Set([entry.path, ...entry.secondary]);
      const packPaths = [...source.matchAll(/property\.([a-z_]+)/g)].map((m) => m[1]);
      const stray = [...new Set(packPaths)].filter((p) => !known.has(p));
      if (stray.length) { bad = `${cls}: pack reads property.${stray[0]} missing from the registry entry`; break; }
    }
    record('size-intensive', 'pack-agreement', bad ? 'fail' : 'pass',
      bad ?? 'both coverage directions hold for all eleven sized classes');
  }

  // ── 3. csv-exports-size-for-every-class — plus the total_units pin ─────────
  {
    const expected = readCase(join(SIZE_INTENSIVE_DIR, 'csv-exports-size-for-every-class'), 'expected.json');
    let bad = null;
    for (const [example, want] of Object.entries(expected.examples)) {
      const [header, row] = render(parseExample(example), { format: 'csv' }).content.split('\n');
      const headers = splitCsvLine(header);
      const cells = splitCsvLine(row);
      const got = Object.fromEntries(['size_basis', 'size_quantity', 'total_units']
        .map((c) => [c, cells[headers.indexOf(c)]]));
      const off = Object.keys(want).find((k) => got[k] !== want[k]);
      if (off) { bad = `${example}: ${off} = "${got[off]}", pinned "${want[off]}"`; break; }
    }
    record('size-intensive', 'csv-exports-size-for-every-class', bad ? 'fail' : 'pass',
      bad ?? `${Object.keys(expected.examples).length} examples pinned (eleven sized classes, mixed_use empty)`);
  }

  // ── 4. report-cover-states-size ────────────────────────────────────────────
  {
    const expected = readCase(join(SIZE_INTENSIVE_DIR, 'report-cover-states-size'), 'expected.json');
    let bad = null;
    for (const { example, label, value } of expected.covers) {
      const { html } = renderReportHtml(parseExample(example), { tier: 'screener' });
      if (!html.includes(`<span>${label}</span><strong>${value}</strong>`)) {
        bad = `${example}: cover missing ${label} ${value}`; break;
      }
    }
    if (!bad && expected.no_drift) {
      const { html } = renderReportHtml(parseExample(expected.no_drift.example), { tier: 'screener' });
      const leaked = expected.no_drift.absent_labels.find((l) => html.includes(`<span>${l}</span>`));
      if (leaked) bad = `${expected.no_drift.example}: multifamily cover gained a ${leaked} fact`;
    }
    record('size-intensive', 'report-cover-states-size', bad ? 'fail' : 'pass',
      bad ?? expected.covers.map((c) => `${c.label} ${c.value}`).join(', '));
  }

  // ── 5. lite-round-trip-non-multifamily ─────────────────────────────────────
  {
    const expected = readCase(join(SIZE_INTENSIVE_DIR, 'lite-round-trip-non-multifamily'), 'expected.json');
    let bad = null;
    const projection = projectUWEnvelopeToLite(toUWEnvelope(parseExample(expected.example)));
    if (!projection.content.includes(`<!-- uw:${expected.anchor} -->`)) {
      bad = `projection carries no ${expected.anchor} anchor`;
    } else {
      const back = compileUWLite(parseUWLite(projection.content));
      const value = back.ok
        ? back.envelope.sections['property']?.content?.[expected.anchor.split('.')[1]]
        : undefined;
      if (value !== expected.value) bad = `round-trip value ${value}, pinned ${expected.value}`;
    }
    record('size-intensive', 'lite-round-trip-non-multifamily', bad ? 'fail' : 'pass',
      bad ?? `${expected.anchor} = ${expected.value} both directions`);
  }

  // ── 6. cc-13-warns-and-does-not-refuse ─────────────────────────────────────
  {
    const dir = join(SIZE_INTENSIVE_DIR, 'cc-13-warns-and-does-not-refuse');
    const expected = readCase(dir, 'expected.json');
    const parsed = parseUWFile(readFileSync(join(dir, 'deal.uwx.md'), 'utf8'));
    const validation = validateUWFile(parsed);
    const hits = validation.issues.filter((i) => i.code === expected.expected_code);
    let bad = null;
    if (hits.length !== 1) bad = `${expected.expected_code} fired ${hits.length} times, expected once`;
    else if (hits[0].severity !== expected.severity) bad = `severity ${hits[0].severity}, expected ${expected.severity}`;
    else if (hits[0].field !== expected.field) bad = `field ${hits[0].field}, expected ${expected.field}`;
    else if (validation.overall_status === expected.overall_status_not) bad = `overall_status is ${validation.overall_status} — CC-13 must never refuse`;
    else {
      const spec = expected.calc_still_computes;
      const decl = (getPackForAssetClass(spec.pack)?.calculations ?? []).find((d) => d.id === spec.calc_id);
      const r = decl ? evaluateCalc(decl, { parsed, prior_results: {}, locale: 'en-US' }) : null;
      if (!r?.ok || r.value !== spec.value) bad = `${spec.calc_id} = ${r?.ok ? r.value : 'error'}, pinned ${spec.value}`;
    }
    record('size-intensive', 'cc-13-warns-and-does-not-refuse', bad ? 'fail' : 'pass',
      bad ?? `warning on ${expected.field}, cap_rate still computes`);
  }

  // ── 7. cc-13-silent-for-mixed-use ──────────────────────────────────────────
  {
    const dir = join(SIZE_INTENSIVE_DIR, 'cc-13-silent-for-mixed-use');
    const expected = readCase(dir, 'expected.json');
    const parsed = parseUWFile(readFileSync(join(dir, 'deal.uwx.md'), 'utf8'));
    const codes = validateUWFile(parsed).issues.map((i) => i.code);
    const leaked = expected.absent_codes.filter((c) => codes.includes(c));
    let bad = leaked.length ? `emitted ${leaked.join(', ')} on a mixed_use document` : null;
    if (!bad && resolveDealSize(parsed) !== expected.resolve_deal_size) {
      bad = 'resolveDealSize synthesized a size for mixed_use';
    }
    record('size-intensive', 'cc-13-silent-for-mixed-use', bad ? 'fail' : 'pass',
      bad ?? 'no CC-13, resolveDealSize null');
  }
}

// ─── Signing suite (RFC 0010) ────────────────────────────────────────────────
//
// Block signatures are an optional capability, so this is a named suite rather
// than a tier: an implementation that does not claim `signing` skips it and is
// still conformant. It runs by default here because the reference
// implementation does claim it.
//
//   blocks/<scenario>/deal.uwx.md + expected.json
//     { keystore, ok, signatures_present, signatures_verified, expected_codes }
//   modules/<scenario>/module.json + expected.json
//     { keystore, policies: { <policy>: { ok, expected_codes } }, verdict }
//
// `keystore: null` means "verify with no signature backend" — the scenario that
// pins the distinction between a signature that passed and one nobody checked.
//
// The fixtures are generated (`scripts/gen-signing-fixtures.mjs`) because a
// signature over a hash of the file it lives in cannot be hand-authored.

const SIGNING_DIR = join(CONFORMANCE_DIR, 'signing');

async function runDocumentSignatures() {
  const signing = await import('@uwmd/signing');
  const dir = join(CONFORMANCE_DIR, 'document-signatures');
  for (const id of readdirSync(dir).filter(name => /^\d/.test(name)).sort()) {
    const fixture = join(dir, id);
    const expected = JSON.parse(readFileSync(join(fixture, 'expected.json'), 'utf8'));
    const source = readFileSync(join(fixture, 'deal.uwx.md'), 'utf8');
    const artifact = JSON.parse(readFileSync(join(fixture, 'signature.json'), 'utf8'));
    let options = {};
    if (expected.backend !== 'none') {
      const store = await signing.loadKeyStoreFile(join(dir, 'keys', expected.backend === 'empty' ? 'empty.json' : 'keystore.json'));
      options = { signatureVerifier: signing.createDocumentSignatureVerifier(store) };
      if (expected.backend === 'trusted') {
        const blocks = await verifyChain(parseUWFile(source), { signatureVerifier: signing.createBlockSignatureVerifier(store) });
        if (blocks.signatures_verified !== (source.match(/```json uw:section=/g) ?? []).length) {
          record('document-signatures', id, 'fail', 'Underlying block attribution unexpectedly failed');
          continue;
        }
      }
    }
    const result = await verifyDocumentSignature(source, artifact, options);
    const pass = result.state === expected.state && (expected.reason === undefined || result.reason === expected.reason);
    record('document-signatures', id, pass ? 'pass' : 'fail', pass ? undefined : JSON.stringify(result));
  }
}

async function runSigning() {
  if (!existsSync(SIGNING_DIR)) return;

  let signing;
  try {
    signing = await import('@uwmd/signing');
  } catch {
    record('signing', 'suite', 'fail', '@uwmd/signing is not built — run npm run build first');
    return;
  }

  await runSigningBlocks(signing);
  await runSigningModules(signing);
}

async function runSigningBlocks(signing) {
  const BLOCKS_DIR = join(SIGNING_DIR, 'blocks');
  if (!existsSync(BLOCKS_DIR)) return;

  const scenarios = readdirSync(BLOCKS_DIR)
    .filter((name) => statSync(join(BLOCKS_DIR, name)).isDirectory())
    .sort();

  for (const id of scenarios) {
    const dir = join(BLOCKS_DIR, id);
    const dealPath = join(dir, 'deal.uwx.md');
    const expectedPath = join(dir, 'expected.json');
    if (!existsSync(dealPath) || !existsSync(expectedPath)) {
      record('signing', `blocks/${id}`, 'fail', 'scenario needs deal.uwx.md and expected.json');
      continue;
    }
    const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));

    let options = {};
    if (expected.keystore) {
      const store = await signing.loadKeyStoreFile(join(BLOCKS_DIR, expected.keystore));
      options = { signatureVerifier: signing.createBlockSignatureVerifier(store) };
    }

    let result;
    try {
      result = await verifyChain(parseUWFile(readFileSync(dealPath, 'utf8')), options);
    } catch (e) {
      record('signing', `blocks/${id}`, 'fail', `verifyChain threw: ${e.message}`);
      continue;
    }

    const codes = [...new Set(result.issues.map((i) => i.code))].sort();
    const wanted = [...expected.expected_codes].sort();
    const mismatches = [];
    if (result.ok !== expected.ok) mismatches.push(`ok ${result.ok} != ${expected.ok}`);
    if (result.signatures_present !== expected.signatures_present) {
      mismatches.push(`signatures_present ${result.signatures_present} != ${expected.signatures_present}`);
    }
    if (result.signatures_verified !== expected.signatures_verified) {
      mismatches.push(`signatures_verified ${result.signatures_verified} != ${expected.signatures_verified}`);
    }
    if (codes.join(',') !== wanted.join(',')) {
      mismatches.push(`codes [${codes.join(', ')}] != [${wanted.join(', ')}]`);
    }
    record('signing', `blocks/${id}`, mismatches.length ? 'fail' : 'pass', mismatches.join('; ') || undefined);
  }

  // Cross-scenario invariant, asserted without a baseline so it binds any
  // implementation: the same bytes verified with and without a backend must
  // agree on how many signatures are *present*. Only `signatures_verified` and
  // the issue list may differ.
  const withBackend = join(BLOCKS_DIR, '01-signed-valid', 'deal.uwx.md');
  const without = join(BLOCKS_DIR, '05-signed-no-backend', 'deal.uwx.md');
  if (existsSync(withBackend) && existsSync(without)) {
    const a = await verifyChain(parseUWFile(readFileSync(withBackend, 'utf8')));
    const b = await verifyChain(parseUWFile(readFileSync(without, 'utf8')));
    const agrees = a.signatures_present === b.signatures_present;
    record(
      'signing',
      'blocks/present-count is backend-independent',
      agrees ? 'pass' : 'fail',
      agrees ? undefined : `${a.signatures_present} != ${b.signatures_present}`,
    );
  }
}


/**
 * Module manifest signatures (RFC 0002, protocol §X.1).
 *
 * Every scenario is run under all three host policies, not just the
 * interesting one. The policy table IS the feature: `04-unsigned` loading under
 * `verify-if-present` and refusing under `require` is the whole distinction,
 * and asserting only one half would let the two collapse into each other
 * unnoticed.
 */
async function runSigningModules(signing) {
  const MODULES_SIG_DIR = join(SIGNING_DIR, 'modules');
  if (!existsSync(MODULES_SIG_DIR)) return;

  const scenarios = readdirSync(MODULES_SIG_DIR)
    .filter((name) => statSync(join(MODULES_SIG_DIR, name)).isDirectory())
    .sort();

  for (const id of scenarios) {
    const dir = join(MODULES_SIG_DIR, id);
    const manifestPath = join(dir, 'module.json');
    const expectedPath = join(dir, 'expected.json');
    if (!existsSync(manifestPath) || !existsSync(expectedPath)) {
      record('signing', `modules/${id}`, 'fail', 'scenario needs module.json and expected.json');
      continue;
    }
    const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
    const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
    const store = await signing.loadKeyStoreFile(join(MODULES_SIG_DIR, expected.keystore));
    const verifier = signing.createModuleSignatureVerifier(store);

    const problems = [];

    for (const [policy, want] of Object.entries(expected.policies)) {
      let result;
      try {
        result = await loadModuleManifestAsync(manifest, {
          hostConformance: 'verifier',
          signaturePolicy: policy,
          signatureVerifier: verifier,
        });
      } catch (e) {
        problems.push(`${policy}: loader threw ${e.message}`);
        continue;
      }
      if (result.ok !== want.ok) {
        const saw = result.ok ? '' : ` (${result.errors.map((e) => e.code).join(', ')})`;
        problems.push(`${policy}: ok ${result.ok} != ${want.ok}${saw}`);
        continue;
      }
      const emitted = new Set(result.errors.map((e) => e.code));
      for (const code of want.expected_codes ?? []) {
        if (!emitted.has(code)) problems.push(`${policy}: missing ${code}`);
      }
    }

    // The verdict is asserted separately from the policies because a host may
    // want the reason without delegating the decision.
    const verdict = await verifyModuleSignature(manifest, { verifier });
    if (verdict.ok !== expected.verdict.ok) {
      problems.push(`verdict ok ${verdict.ok} != ${expected.verdict.ok}`);
    } else if (verdict.ok) {
      if (verdict.kid !== expected.verdict.kid) {
        problems.push(`verdict kid ${verdict.kid} != ${expected.verdict.kid}`);
      }
      if ((verdict.identity ?? null) !== (expected.verdict.identity ?? null)) {
        problems.push(`verdict identity ${verdict.identity} != ${expected.verdict.identity}`);
      }
    } else if (verdict.reason !== expected.verdict.reason) {
      problems.push(`verdict reason ${verdict.reason} != ${expected.verdict.reason}`);
    }

    record('signing', `modules/${id}`, problems.length ? 'fail' : 'pass', problems.join('; ') || undefined);
  }
}


// ─── Sensitivity suite (RFC 0007) ────────────────────────────────────────────
//
// A named suite rather than a calculation fixture family: a sensitivity declaration
// is not a `ModuleCalcDecl`, its result is not a `CalcResult`, and filing it
// under calc/ would mean the calculation runner (and the RFC 0004 case generator
// that reads the same directory) had to branch on fixture shape.
//
//   <scenario>/{deal.uwx.md, sensitivity.json, expected.json}
//
// `expected.grid` is a plain 2-D array of values with `null` for a failed
// cell, which reads far better in a diff than the cell union does. Cell errors
// are asserted separately, by coordinate and code.

const SENSITIVITY_DIR = join(CONFORMANCE_DIR, 'sensitivity');

async function runSensitivity() {
  if (!existsSync(SENSITIVITY_DIR)) return;

  const scenarios = readdirSync(SENSITIVITY_DIR)
    .filter((name) => statSync(join(SENSITIVITY_DIR, name)).isDirectory())
    .sort();

  for (const id of scenarios) {
    const dir = join(SENSITIVITY_DIR, id);
    const dealPath = join(dir, 'deal.uwx.md');
    const declPath = join(dir, 'sensitivity.json');
    const expectedPath = join(dir, 'expected.json');
    if (!existsSync(dealPath) || !existsSync(declPath) || !existsSync(expectedPath)) {
      record('sensitivity', id, 'fail', 'scenario needs deal.uwx.md, sensitivity.json and expected.json');
      continue;
    }
    const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
    const decl = JSON.parse(readFileSync(declPath, 'utf8'));
    const parsed = parseUWFile(readFileSync(dealPath, 'utf8'));
    const ctx = { parsed, prior_results: {}, locale: 'en-US' };
    const problems = [];

    let result;
    try {
      result = evaluateSensitivity(decl, ctx);
    } catch (e) {
      record('sensitivity', id, 'fail', `evaluateSensitivity threw: ${e.message}`);
      continue;
    }

    if (result.ok !== expected.ok) {
      problems.push(`ok ${result.ok} != ${expected.ok}${result.ok ? '' : ` (${result.error?.code})`}`);
    } else if (!expected.ok) {
      if (result.error?.code !== expected.expected_code) {
        problems.push(`code ${result.error?.code} != ${expected.expected_code}`);
      }
    } else {
      if (result.failed_cells !== expected.failed_cells) {
        problems.push(`failed_cells ${result.failed_cells} != ${expected.failed_cells}`);
      }
      if (expected.round_to !== undefined && result.round_to !== expected.round_to) {
        problems.push(`round_to ${result.round_to} != ${expected.round_to}`);
      }
      const actualGrid = (result.grid ?? []).map((row) =>
        row.map((cell) => (cell.ok ? cell.value : null)),
      );
      if (JSON.stringify(actualGrid) !== JSON.stringify(expected.grid)) {
        problems.push(`grid ${JSON.stringify(actualGrid)} != ${JSON.stringify(expected.grid)}`);
      }
      for (const want of expected.expected_cell_errors ?? []) {
        const cell = result.grid?.[want.row]?.[want.col];
        if (cell?.ok !== false) {
          problems.push(`cell [${want.row}][${want.col}] did not fail`);
        } else if (cell.error.code !== want.code) {
          problems.push(`cell [${want.row}][${want.col}] ${cell.error.code} != ${want.code}`);
        }
      }
      // A sweep that edited the document would silently change the deal, and
      // nothing else in the suite would notice.
      for (const [path, value] of Object.entries(expected.assert_unchanged ?? {})) {
        const after = evaluateCalc(
          { id: 'probe', label: 'probe', formula: path, deterministic: true },
          ctx,
        );
        if (after.value !== value) {
          problems.push(`document mutated: ${path} is ${after.value}, expected ${value}`);
        }
      }
    }

    record('sensitivity', id, problems.length ? 'fail' : 'pass', problems.join('; ') || undefined);
  }
}


// ─── Stochastic suite (RFC 0005) ─────────────────────────────────────────────
//
// What this suite pins is NOT the shape of a distribution — that is a
// statistics question with no single right answer — but that the same seed
// produces the same numbers. A stochastic calc two hosts disagree about is not
// a model, it is a rumor.
//
//   <scenario>/{deal.uwx.md, stochastic.json, expected.json}
//
// `expected.summary` is the frozen baseline, minted with --update. Scenarios
// declare their own `exactness`: `exact` for uniform and triangular, which use
// only arithmetic and sqrt, and `tolerance` for normal, whose inverse-CDF tails
// call log() — a function no standard requires to be correctly rounded. Saying
// which is which beats a blanket tolerance that hides the difference.

const STOCHASTIC_DIR = join(CONFORMANCE_DIR, 'stochastic');

function summariesAgree(actual, expected, exactness, relTolerance) {
  const keys = [...new Set([...Object.keys(actual ?? {}), ...Object.keys(expected ?? {})])];
  const problems = [];
  for (const key of keys) {
    const a = actual?.[key];
    const b = expected?.[key];
    if (a === null || b === null || a === undefined || b === undefined) {
      if (a !== b) problems.push(`${key}: ${a} != ${b}`);
      continue;
    }
    if (exactness === 'exact') {
      if (a !== b) problems.push(`${key}: ${a} != ${b}`);
      continue;
    }
    const scale = Math.max(Math.abs(a), Math.abs(b), 1);
    if (Math.abs(a - b) / scale > (relTolerance ?? 1e-9)) {
      problems.push(`${key}: ${a} != ${b} beyond tolerance`);
    }
  }
  return problems;
}

async function runStochastic() {
  if (!existsSync(STOCHASTIC_DIR)) return;

  const scenarios = readdirSync(STOCHASTIC_DIR)
    .filter((name) => statSync(join(STOCHASTIC_DIR, name)).isDirectory())
    .sort();
  const summaries = new Map();

  for (const id of scenarios) {
    const dir = join(STOCHASTIC_DIR, id);
    const dealPath = join(dir, 'deal.uwx.md');
    const declPath = join(dir, 'stochastic.json');
    const expectedPath = join(dir, 'expected.json');
    if (!existsSync(dealPath) || !existsSync(declPath) || !existsSync(expectedPath)) {
      record('stochastic', id, 'fail', 'scenario needs deal.uwx.md, stochastic.json and expected.json');
      continue;
    }
    const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
    const decl = JSON.parse(readFileSync(declPath, 'utf8'));
    const parsed = parseUWFile(readFileSync(dealPath, 'utf8'));
    const ctx = { parsed, prior_results: {}, locale: 'en-US' };
    const problems = [];

    let result;
    try {
      result = evaluateStochastic(decl, ctx);
    } catch (e) {
      record('stochastic', id, 'fail', `evaluateStochastic threw: ${e.message}`);
      continue;
    }

    if (result.ok !== expected.ok) {
      problems.push(`ok ${result.ok} != ${expected.ok}${result.ok ? '' : ` (${result.error?.code})`}`);
      record('stochastic', id, 'fail', problems.join('; '));
      continue;
    }

    if (!expected.ok) {
      if (result.error?.code !== expected.expected_code) {
        problems.push(`code ${result.error?.code} != ${expected.expected_code}`);
      }
      record('stochastic', id, problems.length ? 'fail' : 'pass', problems.join('; ') || undefined);
      continue;
    }

    summaries.set(id, result.summary);

    // Reproducibility is asserted in-process, without any baseline: re-running
    // must return the identical object. This binds any implementation, not just
    // one that happens to match our frozen numbers.
    if (expected.assert_reproducible) {
      const again = evaluateStochastic(decl, ctx);
      if (JSON.stringify(again.summary) !== JSON.stringify(result.summary)) {
        problems.push('re-running the same declaration produced a different summary');
      }
    }

    if (expected.expected_sampled) {
      if (JSON.stringify(result.sampled) !== JSON.stringify(expected.expected_sampled)) {
        problems.push(`sampled ${JSON.stringify(result.sampled)} != ${JSON.stringify(expected.expected_sampled)}`);
      }
    }

    for (const [stat, [lo, hi]] of Object.entries(expected.assert_within ?? {})) {
      const value = result.summary?.[stat];
      if (typeof value !== 'number' || value < lo || value > hi) {
        problems.push(`${stat} ${value} outside [${lo}, ${hi}]`);
      }
    }

    if (UPDATE) {
      expected.summary = result.summary;
      writeFileSync(expectedPath, `${JSON.stringify(expected, null, 2)}
`);
      record('stochastic', id, 'updated');
      continue;
    }
    if (!expected.summary) {
      record('stochastic', id, 'fail', 'missing frozen summary — run with --update');
      continue;
    }
    problems.push(
      ...summariesAgree(result.summary, expected.summary, expected.exactness, expected.relative_tolerance),
    );

    record('stochastic', id, problems.length ? 'fail' : 'pass', problems.join('; ') || undefined);
  }

  // A seed that did not change the stream would make the field decorative and
  // reproducibility accidental — so a scenario can name one it must differ from.
  for (const id of scenarios) {
    const expectedPath = join(STOCHASTIC_DIR, id, 'expected.json');
    if (!existsSync(expectedPath)) continue;
    const expected = JSON.parse(readFileSync(expectedPath, 'utf8'));
    if (!expected.differs_from) continue;
    const mine = summaries.get(id);
    const theirs = summaries.get(expected.differs_from);
    if (mine === undefined || theirs === undefined) continue;
    const same = JSON.stringify(mine) === JSON.stringify(theirs);
    record(
      'stochastic',
      `${id} [differs from ${expected.differs_from}]`,
      same ? 'fail' : 'pass',
      same ? 'a different seed produced an identical summary' : undefined,
    );
  }
}


// ─── Source vocabulary (RFC 0031) ────────────────────────────────────────────
//
// `_meta.provenance.source` is actor-only; resolution methods live in
// `_meta.provenance.resolution`. Five scenarios: the split round-trips, a
// resolution tag in the actor field is an SRC-02 error and is never read as a
// resolution, an unmatched source supersedes instead of replacing (the
// unpoliced-write regression), the retired colon form is neither well-formed
// nor a human write, and a caller-supplied policy list with no coverage
// refuses rather than grants.

const SOURCE_DIR = join(CONFORMANCE_DIR, 'source');

async function runSource() {
  if (!existsSync(SOURCE_DIR)) return;

  const load = (id, file = 'deal.uwx.md') => {
    const content = readFileSync(join(SOURCE_DIR, id, file), 'utf8');
    return { content, parsed: parseUWFile(content) };
  };
  const expectedOf = (id) => JSON.parse(readFileSync(join(SOURCE_DIR, id, 'expected.json'), 'utf8'));
  const srcCodes = (parsed) =>
    [...new Set(validateUWFile(parsed).issues.filter((i) => i.code.startsWith('SRC-')).map((i) => i.code))].sort();

  // 01 — both fields present and distinct; they round-trip independently.
  {
    const id = '01-actor-and-resolution';
    const expected = expectedOf(id);
    const { parsed } = load(id);
    const block = parsed.sections.property;
    const meta = block?.meta?.provenance;
    const problems = [];
    if (meta?.source !== expected.source) problems.push(`source ${meta?.source} != ${expected.source}`);
    if (meta?.resolution !== expected.resolution) problems.push(`resolution ${meta?.resolution} != ${expected.resolution}`);
    const overrides = Array.isArray(block?.content?._overrides) ? block.content._overrides : [];
    const leaf = overrides.find((o) => o.path === 'year_built');
    if (leaf?.resolution !== expected.override_resolution) {
      problems.push(`override resolution ${leaf?.resolution} != ${expected.override_resolution}`);
    }
    const codes = srcCodes(parsed);
    if (codes.join(',') !== [...expected.src_codes].sort().join(',')) {
      problems.push(`SRC codes [${codes.join(', ')}] != [${expected.src_codes.join(', ')}]`);
    }
    record('source', id, problems.length ? 'fail' : 'pass', problems.join('; ') || undefined);
  }

  // 02 — a resolution tag in the actor field: an SRC-02 error, read as
  // stated — never reinterpreted as a resolution (RFC 0081 §3).
  {
    const id = '02-legacy-tag-in-source';
    const expected = expectedOf(id);
    const { parsed } = load(id);
    const block = parsed.sections.property;
    const provenance = block?.meta?.provenance;
    const problems = [];
    if (provenance?.source !== expected.source) problems.push(`source ${provenance?.source} != ${expected.source}`);
    if ((provenance?.resolution ?? null) !== expected.resolution) {
      problems.push(`resolution ${provenance?.resolution} != ${expected.resolution}: a tag in the actor field was read as a resolution`);
    }
    if (block?.meta !== block?.content?._meta) problems.push('the reader did not read _meta as stated');
    const codes = srcCodes(parsed);
    if (codes.join(',') !== [...expected.src_codes].sort().join(',')) {
      problems.push(`SRC codes [${codes.join(', ')}] != [${expected.src_codes.join(', ')}]`);
    }
    const severities = [...new Set(validateUWFile(parsed).issues.filter((i) => i.code === 'SRC-02').map((i) => i.severity))];
    if (severities.join(',') !== expected.severity) problems.push(`SRC-02 severity [${severities}] != ${expected.severity}`);
    record('source', id, problems.length ? 'fail' : 'pass', problems.join('; ') || undefined);
  }

  // 03 — the unpoliced-write regression: catch-all-governed blocks supersede.
  {
    const id = '03-unmatched-supersedes';
    const expected = expectedOf(id);
    const { content, parsed } = load(id);
    const problems = [];

    const replace = applyEdit(content, parsed, {
      kind: 'section_replace', section_id: 'property',
      content: { total_units: 999 }, meta: {},
    }, { actor: 'analyst', source: 'manual' });
    if (replace.ok || replace.error?.code !== expected.replace_error) {
      problems.push(`replace ${replace.ok ? 'succeeded' : replace.error?.code} != refused ${expected.replace_error}`);
    }

    const supersede = applyEdit(content, parsed, {
      kind: 'section_supersede', section_id: 'property',
      content: { total_units: 999 }, meta: {},
    }, { actor: 'analyst', source: 'manual' });
    if (supersede.ok !== expected.supersede_ok) {
      problems.push(`supersede ok ${supersede.ok} != ${expected.supersede_ok}`);
    } else if (supersede.ok) {
      const after = parseUWFile(supersede.content);
      const preserved = (after.superseded.property?.length ?? 0) > 0;
      if (preserved !== expected.prior_preserved) problems.push('prior block was not preserved');
    }

    const replaced = load(id, 'replaced-in-place.uwx.md');
    const provenance = verifyProvenance(replaced.parsed);
    const codes = [...new Set(provenance.issues.map((i) => i.code))].sort();
    const wanted = [...expected.replaced_in_place_codes].sort();
    if (codes.join(',') !== wanted.join(',')) {
      problems.push(`replaced-in-place codes [${codes.join(', ')}] != [${wanted.join(', ')}]`);
    }
    record('source', id, problems.length ? 'fail' : 'pass', problems.join('; ') || undefined);
  }

  // 04 — the retired colon form: SRC-01, and never classified as human.
  {
    const id = '04-colon-form-rejected';
    const expected = expectedOf(id);
    const { content, parsed } = load(id);
    if (hasValidateCase('source', id)) {
      recordValidationOnly('source', id, join(SOURCE_DIR, id, 'expected-validation.json'), parsed, expected.src_codes);
    }
    const problems = [];
    const codes = srcCodes(parsed);
    if (codes.join(',') !== [...expected.src_codes].sort().join(',')) {
      problems.push(`SRC codes [${codes.join(', ')}] != [${expected.src_codes.join(', ')}]`);
    }
    // A human_only policy over the manual-sourced property block: an actor
    // writing as `agent:rent-roll-extractor` must be refused, not classified as human.
    const humanOnly = [
      { source_pattern: 'manual', authority: 'human_only', supersede_on_edit: true },
      { source_pattern: '*', authority: 'human_only', supersede_on_edit: true },
    ];
    const edit = applyEdit(content, parsed, {
      kind: 'section_supersede', section_id: 'property',
      content: { total_units: 999 }, meta: {},
    }, { actor: 'system', source: 'agent:rent-roll-extractor' }, humanOnly);
    if (edit.ok || edit.error?.code !== expected.human_only_edit_refused) {
      problems.push(`colon-form edit ${edit.ok ? 'succeeded' : edit.error?.code} != refused ${expected.human_only_edit_refused}`);
    }
    record('source', id, problems.length ? 'fail' : 'pass', problems.join('; ') || undefined);
  }

  // 05 — a policy list that does not cover the source refuses, never grants.
  {
    const id = '05-custom-policies-no-catchall';
    const expected = expectedOf(id);
    const { content, parsed } = load(id);
    const partial = [
      { source_pattern: 'agent/*', authority: 'either', supersede_on_edit: true },
    ];
    const edit = applyEdit(content, parsed, {
      kind: 'section_supersede', section_id: 'property',
      content: { total_units: 999 }, meta: {},
    }, { actor: 'analyst', source: 'manual' }, partial);
    const ok = !edit.ok && edit.error?.code === expected.edit_refused;
    record('source', id, ok ? 'pass' : 'fail',
      ok ? undefined : `edit ${edit.ok ? 'succeeded' : edit.error?.code} != refused ${expected.edit_refused}`);
  }
  // 06+ — present values outside the §2.6 grammar (RFC 0101): the SRC codes are
  // exact, and any `also_codes` (a retained completeness warning) must appear.
  for (const id of readdirSync(SOURCE_DIR).filter((name) => /^(0[6-9]|[1-9]\d)-/.test(name)).sort()) {
    const expected = expectedOf(id);
    const { parsed } = load(id);
    const problems = [];
    const codes = srcCodes(parsed);
    if (codes.join(',') !== [...expected.src_codes].sort().join(',')) {
      problems.push(`SRC codes [${codes.join(', ')}] != [${expected.src_codes.join(', ')}]`);
    }
    const emitted = validateUWFile(parsed).issues.map((i) => i.code);
    for (const code of expected.also_codes ?? []) if (!emitted.includes(code)) problems.push(`missing ${code}`);
    record('source', id, problems.length ? 'fail' : 'pass', problems.join('; ') || undefined);
  }
}

// ─── §5.3 cross-checks (RFC 0086 CC-17, RFC 0119 NOI) ──────────────────────────────────────
//
// Each case pins three things about one record: its validation projection (the
// (code, severity) set, `expected.json`, also the portable `validate` case),
// the coverage of the checks it names (`expected-coverage.json`, a subset, also
// the portable `coverage` case), and the dictionary metrics it computes or
// leaves null (`case.json`, reference only). Coverage is what tells a clean
// evaluated check from one that silently skipped.
function runCrossChecks() {
  const base = join(CONFORMANCE_DIR, 'cross-checks');
  for (const entry of readdirSync(base, { withFileTypes: true }).filter(e => e.isDirectory()).sort((a, b) => a.name.localeCompare(b.name))) {
    const dir = join(base, entry.name);
    try {
      const parsed = parseUWFile(readFileSync(join(dir, 'deal.uwx.md'), 'utf8'));
      const result = validateUWFile(parsed);
      const seen = new Map(result.issues.map(i => [`${i.code} ${i.severity}`, { code: i.code, severity: i.severity }]));
      const projected = { overall_status: result.overall_status, issues: [...seen.values()].sort((a, b) => a.code.localeCompare(b.code) || a.severity.localeCompare(b.severity)), ...dealFlagPairs(result) };
      const baselinePath = join(dir, 'expected.json');
      if (UPDATE) writeFileSync(baselinePath, `${JSON.stringify(projected, null, 2)}\n`);
      else if (!deepEqual(projected, readCase(dir, 'expected.json'))) throw new Error(`Validation projection differs: ${JSON.stringify(projected)}`);
      const problems = [];
      for (const [code, want] of Object.entries(readCase(dir, 'expected-coverage.json').coverage)) {
        const got = result.coverage[code];
        for (const [member, value] of Object.entries(want)) if (got?.[member] !== value) problems.push(`coverage ${code}.${member}: ${got?.[member]} != ${value}`);
      }
      const testCase = readCase(dir, 'case.json');
      const pack = getPackForAssetClass(parsed.frontmatter.asset_class);
      const evaluate = id => evaluateCalc(pack.calculations.find(c => c.id === id), { parsed, prior_results: {}, locale: 'en-US' });
      for (const [id, want] of Object.entries(testCase.expected_calcs ?? {})) {
        const r = evaluate(id);
        if (!r.ok || r.value !== want) problems.push(`${id}: ${r.ok ? r.value : r.error?.code} != ${want}`);
      }
      for (const id of testCase.refused_calcs ?? []) if (evaluate(id).ok) problems.push(`${id} evaluated; expected a refusal`);
      if (problems.length) throw new Error(problems.join('; '));
      record('cross-checks', entry.name, UPDATE ? 'updated' : 'pass', `${result.overall_status}; ${Object.keys(readCase(dir, 'expected-coverage.json').coverage).map(code => `${code} ${result.coverage[code]?.status}`).join('; ')}`);
    } catch (error) { record('cross-checks', entry.name, 'fail', error.message); }
  }
}

// ─── Main ────────────────────────────────────────────────────────────────────

// The envelope groups are separate processes and the slowest cases, so they start
// before the in-process suites; their suite collects them in its own place.
const envelopeGroups=[
  ['native-complete-carriers',['production.test.mjs']],
  ['authentication-and-admission',['source-boundaries.test.mjs','authentication.test.mjs','closure-production.test.mjs','integration-review.test.mjs','csv-resource.test.mjs']],
  ['retained-review-controls',['retained-probes.test.mjs']],
  ['production-consumer-routes',['routes.test.mjs']],
];
let envelopeSelected;
let envelopeRuns;
function startEnvelopeGroups(){
  envelopeSelected=selectedGroups('extension-envelope',envelopeGroups,selected).map(([name])=>name);
  envelopeRuns=mapLimit(envelopeGroups.filter(([name])=>envelopeSelected.includes(name)),2,async([name,files])=>
    [name,await runProcess(process.execPath,['--test','--test-concurrency=1',...files.map(file=>`conformance/rfc-0089/${file}`)],{cwd:ROOT,timeout:300000})]);
  envelopeRuns.catch(()=>{}); // reported where it is awaited
}

const dispatch = {
  vectors: async () => (await import('./arithmetic-vectors.mjs')).arithmeticVectors(record),
  'document-facts': async () => {
    const { cases, checkDocumentFactsCase } = await import('../conformance/document-facts/checks.mjs');
    for (const c of cases) {
      try { await checkDocumentFactsCase(c); record('document-facts', c.id, 'pass'); }
      catch (error) { record('document-facts', c.id, 'fail', error.message); }
    }
  },
  'extension-envelope': async () => {
    const packet=readCase(join(CONFORMANCE_DIR,'rfc-0089'),'cases.json');
    for(const item of packet.source_cases.filter(item=>item.name!=='empty')) {
      const expected=readCase(join(CONFORMANCE_DIR,'rfc-0089/portable/expected'),`${item.name}.json`);
      const actual=canonicalParsed(parseUWFile(item.source));
      record('extension-envelope',`${item.name} [parse]`,isDeepStrictEqual(actual,expected)?'pass':'fail','Fixed reviewed model projected to the Protocol minimum');
    }
    // An unselected group is indexed but neither run nor reported.
    for(const [name] of envelopeGroups) if(!envelopeSelected.includes(name)) observed.push({suite:'extension-envelope',scenario:name});
    for(const [name,result] of await envelopeRuns)
      record('extension-envelope',name,result.status===0?'pass':'fail',result.status===0?'Production controls passed':`${result.error?.message??''}${result.stdout}\n${result.stderr}`);
  },
  'documents': async () => { runDocuments(); await runMalformedDocuments(); },
  'starter-editor': async () => { await runEditor(); },
  'calc': async () => { runCalculations(); await runRefinement(); },
  'lite': async () => { runLiteFixtures(); runLiteMalformed(); runLiteCompile(); runLiteEquivalence(); },
  'receipts': async () => { await runReceiptIssue(); await runReceiptVerify(); await runReceiptVerify(true); await runReceiptRefuse(); },
  'market-data': async () => { await runMarketData(); },
  'modules': async () => { await runModules(); await runBuiltinClassControls(); await runModuleRegistry(); await runAssetClasses(); },
  'packages': async () => { await runPackages(); },
  'composition': async () => { await runComposition(); },
  'capital-stack': async () => { await runCapitalStack(); },
  'tax': async () => { await runTax(); },
  'lease': async () => { await runLease(); },
  'recoveries': async () => { await runRecoveries(); },
  'institution-config': async () => { await runInstitutionConfig(); },
  'reserve-draw-bindings': async () => {
    const base = join(CONFORMANCE_DIR, 'reserve-draw-bindings');
    for (const entry of readdirSync(base, { withFileTypes: true }).filter(e => e.isDirectory()).sort((a,b) => a.name.localeCompare(b.name))) {
      const dir = join(base, entry.name);
      try {
        const parsed = parseUWFile(readFileSync(join(dir, 'deal.uwx.md'), 'utf8'));
        const plan = existsSync(join(dir, 'plan.json')) ? readCase(dir, 'plan.json') : undefined;
        const before = JSON.stringify({ parsed, plan });
        const wanted = readCase(dir, 'expected.json');
        const got = await verifyReserveDrawBindings(parsed, plan);
        const projection = { state: got.state, issues: got.issues.map(i => ({ code: i.code })) };
        if (JSON.stringify(projection) !== JSON.stringify(wanted) || before !== JSON.stringify({ parsed, plan })) throw new Error(`Draw binding mismatch: ${JSON.stringify(projection)}`);
        record('reserve-draw-bindings', entry.name, 'pass', got.state);
      } catch (error) { record('reserve-draw-bindings', entry.name, 'fail', error.message); }
    }
  },
  'reserve-accounts': async () => {
    const base = join(CONFORMANCE_DIR, 'reserve-accounts');
    for (const entry of readdirSync(base, { withFileTypes: true }).filter(e => e.isDirectory()).sort((a,b) => a.name.localeCompare(b.name))) {
      const dir = join(base, entry.name);
      try {
        const parsed = parseUWFile(readFileSync(join(dir, 'deal.uwx.md'), 'utf8'));
        const before = JSON.stringify(parsed);
        const wanted = readCase(dir, 'expected.json');
        const got = await verifyReserveAccounts(parsed);
        const projection = { state: got.state, issues: got.issues.map(i => ({ code: i.code })) };
        if (JSON.stringify(projection) !== JSON.stringify(wanted) || before !== JSON.stringify(parsed)) throw new Error(`Reserve verifier mismatch: ${JSON.stringify(projection)}`);
        if (entry.name === 'verified-source-classes' && blockPayload(getSection(parsed, 'sources_uses')).uses.capex_projects[0].amount !== 30) throw new Error('Gross expenditure changed');
        record('reserve-accounts', entry.name, 'pass', got.state);
      } catch (error) { record('reserve-accounts', entry.name, 'fail', error.message); }
    }
  },
  'hedge': async () => { await runHedge(); },
  'capex': async () => { await runCapex(); },
  'lease-up': async () => { await runLeaseUp(); },
  'lease-up-projection': async () => { await runLeaseUpProjection(); },
  'property-cash-flow-assembly': async () => { await runPropertyCashFlowAssembly(); },
  'cash-flow': async () => { await runCashFlow(); },
  'waterfall': async () => { await runWaterfall(); },
  'portfolio-relationships': async () => { await runPortfolioRelationships(); },
  'standalone': async () => { await runStandalone(); },
  'capability': async () => { await runCapability(); },
  'locale': async () => { await runLocale(); },
  'currency': async () => { await runCurrency(); },
  'pro-forma': async () => {
    const subset = (actual, expected) => {
      if (Array.isArray(expected)) { assert.equal(actual.length, expected.length); expected.forEach((v,i) => subset(actual[i],v)); }
      else if (expected && typeof expected === 'object') for (const [k,v] of Object.entries(expected)) subset(actual[k],v);
      else assert.deepEqual(actual,expected);
    };
    for (const entry of readdirSync(join(CONFORMANCE_DIR,'pro-forma'), { withFileTypes: true }).filter(d => d.isDirectory())) {
      try {
        const dir = join(CONFORMANCE_DIR,'pro-forma',entry.name);
        subset(verifyProForma(readFileSync(join(dir,'deal.uwx.md'),'utf8')), JSON.parse(readFileSync(join(dir,'expected.json'),'utf8')));
        record('pro-forma',entry.name,'pass');
      } catch (error) { record('pro-forma',entry.name,'fail',error.message); }
    }
  },
  'metrics': async () => {
    const expected = readCase(join(CONFORMANCE_DIR, 'metrics'), 'expected.json');
    const actual = verifyExamples(ROOT);
    const wanted = new Map(expected.map(e => [e.example, e]));
    for (const result of actual) {
      record('metrics', result.example, isDeepStrictEqual(result, wanted.get(result.example)) ? 'pass' : 'fail',
        `${result.counts.verified} verified, ${result.counts.failed} failed, ${result.counts.unverifiable} unverifiable (recorded findings)`);
      wanted.delete(result.example);
    }
    for (const missing of wanted.keys()) record('metrics', missing, 'fail', 'Expected example missing');
    for (const [name, run] of metricControls(ROOT)) {
      try { run(); record('metrics', name, 'pass'); }
      catch (error) { record('metrics', name, 'fail', error.message); }
    }
  },
  'size-intensive': async () => { await runSizeIntensive(); },
  'signing': async () => { await runSigning(); },
  'document-signatures': async () => { await runDocumentSignatures(); },
  'sensitivity': async () => { await runSensitivity(); },
  'stochastic': async () => { await runStochastic(); },
  'source': async () => { await runSource(); },
  'scenario': async () => { runScenario(); },
  'cross-checks': async () => { runCrossChecks(); },
};
const dispatchKey = suiteFamily;
const dispatched = new Set(selected.map(c => dispatchKey(c.suite)));
try {
  assertDispatch(Object.keys(dispatch));
  if (dispatched.has('extension-envelope')) startEnvelopeGroups();
  for (const suite of dispatched) {
    if (!dispatch[suite]) throw new Error(`No runner for suite: ${suite}`);
    await dispatch[suite]();
    await new Promise(done => setImmediate(done)); // let running processes report
  }
  // Mixed suites execute all their existing assertions. Check their complete
  // coverage before selecting report rows, so filtering cannot hide omissions.
  const exercised = [...index.values()].filter(c => dispatched.has(dispatchKey(c.suite)));
  assertCoverage(exercised, observed);
  assertCoverage(selected, results);
} catch (error) {
  console.error(`Corpus coverage error: ${error.message}`);
  process.exit(2);
}

const failures = results.filter((r) => r.status === 'fail');
const updates = results.filter((r) => r.status === 'updated');
const passes = results.filter((r) => r.status === 'pass');

if (JSON_OUT) {
  console.log(JSON.stringify({ results, summary: { pass: passes.length, fail: failures.length, updated: updates.length }, by_target: Object.fromEntries([...new Set(results.map(r => r.target))].map(target => [target, { pass: results.filter(r => r.target === target && r.status === 'pass').length, fail: results.filter(r => r.target === target && r.status === 'fail').length, updated: results.filter(r => r.target === target && r.status === 'updated').length }])) }, null, 2));
} else {
  console.log('');
  for (const target of [...new Set(results.map(r => r.target))]) {
    const rows = results.filter(r => r.target === target);
    console.log(`${target}: ${rows.filter(r => r.status === 'pass').length} pass, ${rows.filter(r => r.status === 'fail').length} fail, ${rows.filter(r => r.status === 'updated').length} updated`);
  }
  console.log(`Summary: ${passes.length} pass, ${failures.length} fail${updates.length ? `, ${updates.length} updated` : ''}`);
}

process.exit(failures.length > 0 ? 1 : 0);
