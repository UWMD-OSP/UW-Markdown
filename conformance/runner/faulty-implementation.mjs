#!/usr/bin/env node
// Deliberately wrong implementations, used by test_faulty_implementations.py.
//
//   node conformance/runner/faulty-implementation.mjs <fault> <command> <args...>
//
// It asks the reference implementation or adapter, then makes the one mistake
// the fault names. The corpus must catch every one of them; `none` makes no
// mistake, which shows the wrapper itself is not what fails.

import { spawnSync } from 'node:child_process';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { ADAPTER_OPERATIONS } from '../../scripts/conformance-targets.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const CLI = join(HERE, '..', '..', 'packages', 'uwmd-cli', 'bin', 'uwmd.mjs');
const ADAPTER = join(HERE, 'reference-adapter.mjs');

/** fault: { command: (answer, args) => [changed answer, exit code?] } */
const FAULTS = {
  none: {},
  // Pro-forma: a wrong statement is reported as a verified one.
  'reports-failures-as-verified': {
    'verify-pro-forma': (a) => {
      a.coverage.by_verdict = { verified: a.coverage.total, failed: 0, unverifiable: 0 };
      a.exit_code = 0;
      return [a, 0];
    },
  },
  // Portfolio: every profile is well formed; a total is good whatever its children were.
  'accepts-any-portfolio': { 'validate-portfolio': (a) => [{ ...a, errors: [] }] },
  'ignores-failed-children': { 'verify-rollup': (a) => [{ ...a, verdict: 'verified' }] },
  'orders-parents-first': { 'resolve-composite': (a) => [{ ...a, order: a.order.reverse() }] },
  // Sensitivity: a cell that could not be computed reads as zero; the sweep edits the deal.
  'hides-failed-cells': {
    'evaluate-sensitivity': (a) => [{ ...a, failed_cells: 0, grid: a.grid.map((row) => row.map((c) => (c.ok ? c : { ok: true, value: 0 }))) }],
  },
  'writes-the-sweep-back': {
    'evaluate-sensitivity': (a) => [{ ...a, after: Object.fromEntries(Object.keys(a.after).map((path) => [path, 0.08])) }],
  },
  // Stochastic: one stream whatever the seed says; a second run that differs in the last digits.
  'ignores-the-seed': { 'evaluate-stochastic': (a) => [{ ...a, summary: { mean: 1 }, repeat: { summary: { mean: 1 } } }] },
  'drifts-between-runs': { 'evaluate-stochastic': (a) => [{ ...a, repeat: { summary: { ...a.summary, mean: a.summary.mean + 0.01 } } }] },
  // Document facts: anything is a fact; anywhere will do; the target is edited in place; digests go unchecked.
  'accepts-any-facts': { 'validate-document-facts': (a) => [{ ...a, errors: [] }] },
  'projects-into-any-target': {
    'project-document-facts': (a) => [{ ...a, edits: Object.entries(a.request.document.facts).map(([fact, f]) => ({ fact, field: fact.split('.')[1], value: f.value })) }],
  },
  'edits-the-target': { 'project-document-facts': (a) => [{ ...a, target_after: { edited: true } }] },
  'reads-a-tampered-package': { 'read-document-facts-package': (a) => [a.error ? { document: {} } : a] },
  // Representations: findings are dropped, a value written as a percent is off in its last
  // digit while its fraction twin is not, an unmapped field compiles, a missing part gives a smaller collection, the archive holds the time,
  // source evidence is copied into the context.
  'accepts-any-lite': { 'read-lite': () => [{ issues: [], canonical: '{}', rendered: '' }] },
  'divides-percents-in-binary': { 'read-lite': (a, [file]) => [!file.includes('percents') ? a : { ...a, canonical: a.canonical.replace(/\d(?=\D*$)/, (d) => String((Number(d) + 1) % 10)) }] },
  'compiles-anything': { 'compile-lite': (a) => [{ ...a, ok: true, report: { ...a.report, issues: [] } }] },
  'merges-what-it-has': { 'resolve-composition': (a) => [{ ...a, status: 'resolved', issues: [], sections: { rent_roll: { units: [] } } }] },
  'stamps-the-archive': { 'roundtrip-package': (a) => [{ ...a, repeat: { archive: `${a.archive}AAAA` } }] },
  'leaks-source-evidence': {
    'project-package-context': (a) => [{ ...a, context: { ...a.context, leak: 'MUST NOT APPEAR / Example source-evidence stand-in' } }],
  },
  // Modules: nothing is refused, registry order decides, a fallback is not reported.
  'loads-any-module': { 'load-module': () => [{ ok: true, errors: [] }] },
  'lets-the-last-module-win': {
    'load-registry': () => [{ owners: { sections: {}, calculations: {}, view_models: {} }, view_model_display_names: {}, evaluations: [], values: {}, issues: [] }],
  },
  'falls-back-in-silence': { 'resolve-asset-class': (a) => [{ ...a, status: 'resolved', issue: undefined }] },
  // Integrity: present means verified, a missing signature is no problem, "cannot check"
  // is reported as forged, and as good.
  'calls-every-block-verified': {
    'verify-block-chain': (a) => [{ ...a, ok: true, issues: [], signatures_verified: a.signatures_present }],
  },
  'loads-unsigned-modules': { 'load-module': () => [{ ok: true, errors: [] }] },
  'reads-unknown-keys-as-forged': { 'verify-module-signature': () => [{ ok: false, reason: 'invalid' }] },
  'trusts-an-unchecked-signature': { 'verify-document-signature': () => [{ state: 'verified' }] },
};

const [fault, command, ...args] = process.argv.slice(2);
if (!Object.hasOwn(FAULTS, fault)) throw new Error(`unknown fault: ${fault}`);
const real = spawnSync(process.execPath, [ADAPTER_OPERATIONS.includes(command) ? ADAPTER : CLI, command, ...args], { encoding: 'utf8', maxBuffer: 64_000_000 });
process.stderr.write(real.stderr);
const change = FAULTS[fault][command];
if (!change) {
  process.stdout.write(real.stdout);
  process.exitCode = real.status;
} else {
  const [answer, exit = real.status] = change(JSON.parse(real.stdout), args);
  process.stdout.write(`${JSON.stringify(answer)}\n`);
  process.exitCode = exit;
}
