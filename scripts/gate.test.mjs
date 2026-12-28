import assert from 'node:assert/strict';
import { dirname, resolve, join } from 'node:path';
import { existsSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { createPlanner, fullPlan, parseCommand, runSteps } from './gate.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const planner = createPlanner(root);
// Joined, so that this file does not itself count as their reader.
const UNKNOWN = [['new-folder', 'file.json'], ['conformance', 'unheard-of', 'input.json'], ['spec', 'unknown.bin']].map(path => path.join('/'));
const PAGE = ['docs', 'GLOSSARY.md'].join('/');
const modified = (...paths) => paths.map(path => ({ path, status: 'M' }));
const testsOf = plan => Object.values(plan.tests).flat();

test('commands of package.json are split into node tests and scripts, and nothing else is accepted', () => {
  assert.deepEqual(parseCommand('node --test a.test.mjs b.test.mjs && node c.mjs'), { tests: ['a.test.mjs', 'b.test.mjs'], scripts: ['c.mjs'] });
  assert.throws(() => parseCommand('python x.py'), /cannot run/);
});

test('the full plan names every package, node test, suite and guard', () => {
  const plan = fullPlan(root);
  assert.equal(plan.build, true);
  assert.equal(plan.suites, 'all');
  assert.equal(plan.docs, 'build');
  assert.deepEqual(plan.lint, ['.']);
  assert.ok(Object.values(plan.tests).every(files => files === 'all') && Object.keys(plan.tests).length === 9);
  for (const guard of ['validate-schemas', 'verify-packages', 'verify-lockfile', 'verify-versions', 'verify-indexes', 'verify-codes', 'verify-release']) assert.ok(plan.guards.includes(`scripts/${guard}.mjs`), guard);
  assert.ok(plan.nodeTests.includes('scripts/conformance-targets.test.mjs') && plan.nodeTests.includes('scripts/release-state.test.mjs'));
});

test('a source edit selects its tests in every package, its suites, type checks and packing', () => {
  const plan = planner.plan(modified('packages/uwmd-verify/src/waterfall.ts'));
  assert.equal(plan.everything, null);
  assert.equal(plan.build, true);
  assert.ok(plan.tests['packages/uwmd-verify'].includes('src/waterfall.test.ts'));
  assert.ok(plan.tests['packages/uwmd-core'].length > 0);
  assert.ok(plan.suites.includes('waterfall') && !plan.suites.includes('locale'));
  assert.ok(plan.typecheck.includes('packages/uwmd-verify') && plan.typecheck.includes('packages/uwmd-core') && plan.typecheck.includes('packages/uwmd-cli'));
  assert.ok(plan.guards.includes('scripts/verify-packages.mjs') && plan.guards.includes('scripts/verify-codes.mjs'));
  assert.ok(testsOf(plan).length < planner.testCount / 2, 'a leaf check does not run most tests');
});

test('a documentation page selects its readers and its page, not a build', () => {
  const plan = planner.plan(modified(PAGE));
  assert.equal(plan.everything, null);
  assert.equal(plan.build, false);
  assert.deepEqual(testsOf(plan), []);
  assert.deepEqual(plan.suites, []);
  assert.deepEqual(plan.docs, [PAGE]);
  assert.ok(plan.guards.includes('scripts/verify-indexes.mjs'));
  assert.ok(plan.notRun.some(line => line.includes('conformance')) && plan.notRun.some(line => line.includes('unit tests')));
});

test('a fixture selects its suite, and a removed page the whole site', () => {
  const plan = planner.plan(modified('conformance/waterfall/simple/deal.uwx.md'));
  assert.ok(plan.suites.includes('waterfall') && !plan.suites.includes('locale'));
  assert.equal(plan.docs, null, 'a fixture is not a page');
  assert.equal(planner.plan([{ path: PAGE, status: 'D' }]).docs, 'build');
});

test('a file named by the data of a case selects the suite that reads the case', () => {
  const plan = planner.plan(modified('conformance/documents/fixtures/02-full-multifamily.uwx.md'));
  assert.ok(plan.suites.includes('institution-config') && plan.suites.includes('documents'));
});

test('what cannot be traced runs everything, and says why', () => {
  for (const path of ['package.json', 'package-lock.json', 'packages/uwmd-core/package.json', 'packages/uwmd-core/tsconfig.json', 'packages/uwmd-core/vitest.config.ts',
    'biome.json', 'scripts/gate.mjs', 'scripts/affected.mjs', ...UNKNOWN]) {
    const plan = planner.plan(modified(PAGE, path));
    assert.match(plan.everything ?? '', new RegExp(path.replaceAll('.', '\\.')), path);
    assert.equal(plan.suites, 'all');
    assert.deepEqual(plan.notRun, []);
  }
});

test('steps report each failure and a failed start, and respect the limit', async () => {
  const lines = []; let running = 0; let most = 0;
  const step = (name, weight, status) => ({ name, weight, run: async () => { running += weight; most = Math.max(most, running); await new Promise(r => setTimeout(r, 5)); running -= weight; return { status, stdout: `${name} output`, stderr: '', ...(status === null ? { error: new Error('no such program') } : {}) }; } });
  const ok = await runSteps([step('a', 2, 0), step('b', 2, 1), step('c', 1, null), step('d', 9, 0)], { limit: 3, log: line => lines.push(line) });
  assert.equal(ok, false);
  assert.ok(most <= 9);
  assert.match(lines.join('\n'), /\[FAIL\] b[\s\S]*b output/);
  assert.match(lines.join('\n'), /\[FAIL\] c[\s\S]*no such program/);
  assert.match(lines.join('\n'), /\[ok\] +a/);
  assert.equal(await runSteps([step('a', 1, 0)], { limit: 1, log: () => {} }), true);
});

test('the full gate includes example arithmetic, hunter, runner, host and profile comparison checks', () => {
  const plan = fullPlan(root);
  assert.ok(plan.nodeTests.includes('scripts/example-figures.test.mjs'));
  assert.ok(plan.nodeTests.includes('scripts/hunt/hunt.test.mjs'));
  assert.deepEqual(plan.extraChecks, ['portable runner tests', 'independent host tests', 'profile comparison']);
});
test('quick plans select host, hunter and runner checks for their source changes', () => {
  const host = planner.plan(modified('implementations/python/uwmd_stochastic.py'));
  assert.ok(host.extraChecks.includes('independent host tests'));
  assert.ok(host.extraChecks.includes('profile comparison'));
  assert.ok(planner.plan(modified('scripts/hunt/generate.mjs')).nodeTests.includes('scripts/hunt/hunt.test.mjs'));
  assert.ok(planner.plan(modified('conformance/runner/runner.py')).extraChecks.includes('portable runner tests'));
});
test('constructing a plan never writes its dependency cache', () => {
  const directory = mkdtempSync(join(tmpdir(), 'plan-'));
  const cache = join(directory, 'cache.json');
  try {
    createPlanner(root, { cache }).plan(modified('scripts/hunt/generate.mjs'));
    assert.equal(existsSync(cache), false);
  } finally { rmSync(directory, { recursive: true, force: true }); }
});
