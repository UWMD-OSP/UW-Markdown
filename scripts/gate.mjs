#!/usr/bin/env node
// The gate in one command, or the part of it that a change can affect.
//
//   npm run check                  build, unit tests, test type checks,
//                                  conformance, every guard, lint, docs site
//   npm run check:quick            only what the changed files can affect
//   npm run check:quick -- --base=main   changes since a commit (default HEAD)
//   npm run check:quick -- --plan        show the selection and why, run nothing
//
// The full gate runs every step on every run: nothing is skipped or remembered
// from an earlier one. TypeScript's incremental state only saves compiler work.
// Quick never guesses. A change it cannot trace runs everything, and it lists
// what it did not run.
import { execFileSync } from 'node:child_process';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { join, posix, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createGraph } from './affected.mjs';
import { buildPackages, workspacePackages } from './build-packages.mjs';
import { processLimit, runProcess } from './pool.mjs';

const GUARDS = ['validate-schemas', 'verify-packages', 'verify-lockfile', 'verify-versions', 'verify-indexes', 'verify-codes', 'verify-release', 'verify-gate'];
const EXTRA_CHECKS = [
  { name: 'portable runner tests', args: ['-B', '-m', 'unittest', 'discover', '-s', 'conformance/runner', '-p', 'test_*.py'] },
  { name: 'independent host tests', args: ['-B', '-m', 'unittest', 'discover', '-s', 'implementations/python', '-p', 'test_*.py'] },
  { name: 'profile comparison', args: ['-B', 'implementations/python/run_profile_cases.py'] },
];
const RUNNER = 'scripts/run-conformance.mjs';
const DOCS_COPY = 'tools/docs-site/scripts/prebuild.mjs';
/** A fast suite that imports the runner, which loads the built packages whole. */
const LOADS_ALL = 'scenario';
const PACKING = 'scripts/verify-packages.mjs';
const CONTENT = 'scripts/verify-indexes.mjs';

/** Files that decide how the checks themselves run, or what they resolve. */
const SETUP = [
  /^(?:package|package-lock|biome)\.json$/, /^\.(?:npmrc|gitattributes|gitignore|nvmrc)$/,
  /^packages\/[^/]+\/(?:package\.json|tsconfig[^/]*\.json|vitest\.config\.\w+)$/,
  /^scripts\/(?:gate|affected|build-packages|pool)\.mjs$/,
];
/** Files that may have no reader in the gate: prose, and tools with checks of their own. */
const UNREAD = [/\.md$/, /^LICENSE$/, /^\.github\//, /^experiments\//, /^tools\/(?!docs-site\/)/, /\.py$/];
/** A reader that names a whole tree runs, but does not show that a new file in it is known. */
const WHOLE = / names (?:conformance|spec)(?:\/…)?$/;

/** This file's test names every step but starts none. It depends on which files exist and what the code imports. */
const OWN_TEST = 'scripts/gate.test.mjs';

/** `node --test a b && node c` as its parts; any other command is an error. */
export function parseCommand(command) {
  const parts = { tests: [], scripts: [] };
  for (const step of command.split('&&').map(s => s.trim())) {
    const [node, ...args] = step.split(/\s+/);
    if (node !== 'node' || !args.length) throw new Error(`The gate cannot run "${step}"`);
    if (args[0] === '--test') parts.tests.push(...args.slice(1));
    else if (args.length === 1) parts.scripts.push(args[0]);
    else throw new Error(`The gate cannot run "${step}"`);
  }
  return parts;
}

function parts(root) {
  const { scripts } = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
  const nodeTests = new Set(); const guards = [];
  for (const name of ['conformance', ...GUARDS]) {
    const command = parseCommand(scripts[name]);
    for (const t of command.tests) nodeTests.add(t);
    if (name !== 'conformance') guards.push(...command.scripts);
  }
  nodeTests.add('scripts/example-figures.test.mjs');
  nodeTests.add('scripts/draft-boundaries.test.mjs');
  nodeTests.add('scripts/hunt/hunt.test.mjs');
  const packages = workspacePackages(root);
  const tested = packages.filter(({ dir, manifest }) => {
    const script = manifest.scripts?.test;
    if (script !== undefined && script !== 'vitest run') throw new Error(`${dir}: the gate cannot run "${script}"`);
    return script !== undefined;
  }).map(p => p.dir);
  return { nodeTests: [...nodeTests], guards, packages, tested };
}

export function fullPlan(root, everything = null) {
  const { nodeTests, guards, tested } = parts(root);
  return { everything, build: true, typecheck: 'all', tests: Object.fromEntries(tested.map(dir => [dir, 'all'])), suites: 'all', nodeTests, guards, extraChecks: EXTRA_CHECKS.map(check => check.name), lint: ['.'], docs: 'build', scan: [], notRun: [] };
}

const git = (root, ...args) => execFileSync('git', args, { cwd: root, encoding: 'utf8', maxBuffer: 1 << 28 }).split('\0').filter(Boolean);

/** Changes since `base`: tracked edits, both sides of a rename, and new files. */
export function changedFiles(root, base) {
  const fields = git(root, 'diff', '--name-status', '--no-renames', '-z', base, '--');
  const changes = [];
  for (let i = 0; i < fields.length; i += 2) changes.push({ path: fields[i + 1], status: fields[i] });
  for (const path of git(root, 'ls-files', '--others', '--exclude-standard', '-z')) changes.push({ path, status: 'A', untracked: true });
  return changes;
}

export function createPlanner(root, { cache = join(root, 'node_modules/.cache/uwmd-affected.json') } = {}) {
  const files = git(root, 'ls-files', '--cached', '--others', '--exclude-standard', '-z').filter((f, i, all) => all.indexOf(f) === i && existsSync(join(root, f)));
  const graph = createGraph(root, files, { cache });
  const { nodeTests, guards, packages, tested } = parts(root);
  const unit = files.filter(f => /\.test\.ts$/.test(f) && tested.some(dir => f.startsWith(`${dir}/`)));
  const reach = new Map([...unit, ...nodeTests.filter(f => f !== OWN_TEST), ...guards, DOCS_COPY].map(f => [f, graph.reach(f)]));
  const suites = graph.members(RUNNER, 'dispatch');
  // Case data can hold the path of another file. Whoever reads the data depends on both.
  const data = files.filter(f => /^(?:conformance|examples)\/.*\.json$/.test(f)).map(path => ({ path, text: readFileSync(join(root, path), 'utf8') }));
  const namedBy = path => /^(?:conformance|examples|spec)\//.test(path) ? data.filter(d => d.path !== path && d.text.includes(path.split('/').slice(-2).join('/'))).map(d => d.path) : [];
  const roots = new Set(files.map(f => f.split('/')[0]));

  const uses = new Map(packages.map(({ dir, manifest: m }) => [dir, Object.keys({ ...m.dependencies, ...m.devDependencies, ...m.peerDependencies, ...m.optionalDependencies })]));
  const nameOf = new Map(packages.map(p => [p.dir, p.manifest.name]));
  const withDependents = dirs => {
    const all = new Set(dirs);
    for (let size = 0; size !== all.size;) {
      size = all.size;
      for (const [dir, needs] of uses) if ([...all].some(d => needs.includes(nameOf.get(d)))) all.add(dir);
    }
    return packages.map(p => p.dir).filter(d => all.has(d));
  };
  const typechecked = new Set(packages.filter(p => p.manifest.scripts?.['typecheck:tests']).map(p => p.dir));

  function plan(changes) {
    for (const { path } of changes) {
      if (SETUP.some(rule => rule.test(path))) return fullPlan(root, `${path} decides how the checks run`);
      if (!roots.has(path.split('/')[0])) return fullPlan(root, `${path} is in a place this repository has not used before`);
    }
    const why = new Map(); // check -> reason
    const extraChecks = new Set();
    const checked = new Set(); const pages = []; let site = false; let copy = false; let packing = false;
    for (const { path, status } of changes) {
      const pack = /^packages\/[^/]+/.exec(path)?.[0];
      let readers = 0; const holders = namedBy(path);
      // The import graph reads JS/TS. Python and its corpus use a conservative
      // tree boundary so a changed helper can never lose its host checks.
      if (/^(?:implementations\/python|conformance|spec)\//.test(path)) {
        for (const check of EXTRA_CHECKS) {
          extraChecks.add(check.name);
          why.set(check.name, `${path}: used by the portable or independent host checks`);
        }
      }
      for (const [name, r] of [...reach, ...[...suites].map(([n, r]) => [`suite ${n}`, r])]) {
        const holder = r.why(path) === null ? holders.find(h => r.affectedBy(h)) : undefined;
        const reason = holder ? `${holder} names it, and ${r.why(holder)}` : r.why(path);
        if (reason === null) continue;
        if (name === DOCS_COPY) { if (!WHOLE.test(reason)) { copy = true; readers++; } continue; }
        if (!WHOLE.test(reason)) readers++;
        if (!why.has(name)) why.set(name, `${path}: ${reason}`);
        // A test's types can depend on a data file it imports.
        if (/\.test\.ts$/.test(name) && r.touched.has(path)) checked.add(/^packages\/[^/]+/.exec(name)[0]);
      }
      if (pack && /\.tsx?$/.test(path)) { checked.add(pack); readers++; }
      if (pack && !/\.test\.ts$/.test(path)) packing = true;
      const copied = reach.get(DOCS_COPY).why(path);
      if (path.startsWith('tools/docs-site/') || (copied !== null && !WHOLE.test(copied) && path.endsWith('.md'))) {
        readers++;
        if (path.endsWith('.md') && status !== 'D') pages.push(path); else if (path !== 'tools/docs-site/README.md') site = true;
      }
      if (!readers && !UNREAD.some(rule => rule.test(path))) return fullPlan(root, `nothing here is known to read ${path}`);
    }
    if (!changes.length) return { everything: null, build: false, typecheck: [], tests: {}, suites: [], nodeTests: [], guards: [], extraChecks: [], lint: [], docs: null, scan: [], notRun: ['everything: no file has changed'], why };

    const names = () => [...suites.keys()].filter(n => why.has(`suite ${n}`));
    const tests = {};
    for (const dir of tested) {
      const mine = unit.filter(f => f.startsWith(`${dir}/`)); const hit = mine.filter(f => why.has(f));
      if (hit.length) tests[dir] = hit.length === mine.length ? 'all' : hit.map(f => f.slice(dir.length + 1));
    }
    const typecheck = withDependents(checked).filter(d => typechecked.has(d));
    // Every changed file is public content, so the content guard always runs.
    if (packing && !why.has(PACKING)) why.set(PACKING, 'a package changed');
    const laidOut = changes.find(c => c.status !== 'M' || /\.(?:m?[jt]s|tsx)$/.test(c.path));
    // A selection of narrow tests may never load the packages whole, as users do.
    if (packing && !names().length) why.set(`suite ${LOADS_ALL}`, 'loads both packages through their entry points');
    if (laidOut) why.set(OWN_TEST, `${laidOut.path}: files or imports changed`);
    if (!why.has(CONTENT)) why.set(CONTENT, 'reads every file');
    const chosen = {
      everything: null, typecheck, tests, suites: names().length === suites.size ? 'all' : names(),
      extraChecks: [...extraChecks],
      nodeTests: nodeTests.filter(f => why.has(f)), guards: guards.filter(f => why.has(f)),
      lint: changes.filter(c => c.status !== 'D' && /\.(?:[cm]?[jt]sx?|jsonc?)$/.test(c.path)).map(c => c.path),
      docs: site ? 'build' : pages.length ? pages : copy ? [] : null,
      scan: changes.filter(c => c.untracked).map(c => c.path), why,
    };
    const needsBuild = f => reach.get(f)?.needsBuild || f === PACKING;
    chosen.build = extraChecks.size > 0 || checked.size > 0 || Object.keys(tests).length > 0 || names().length > 0 || [...chosen.nodeTests, ...chosen.guards].some(needsBuild);

    const ran = Object.entries(tests).reduce((n, [dir, t]) => n + (t === 'all' ? unit.filter(f => f.startsWith(`${dir}/`)).length : t.length), 0);
    const missing = (label, all, some) => { const left = all.filter(x => !some.includes(x)); return left.length ? [`${label}: ${left.join(', ')}`] : []; };
    chosen.notRun = [
      ...(ran < unit.length ? [`unit tests: ${unit.length - ran} of ${unit.length} test files`] : []),
      ...missing('conformance suites', [...suites.keys()], names()),
      ...missing('additional checks', EXTRA_CHECKS.map(check => check.name), chosen.extraChecks),
      ...missing('guards', guards, chosen.guards), ...missing('guard and runner tests', nodeTests, chosen.nodeTests),
      ...missing('type checks of tests', [...typechecked], typecheck),
      ...(chosen.docs === 'build' ? [] : [chosen.docs ? 'docs site: the full site build (pages are checked one by one)' : 'docs site']),
      'lint of unchanged files',
      ...(changes.some(c => /^tools\/(?!docs-site\/)/.test(c.path)) ? ['the editor, viewer and extension checks, which are not part of this gate'] : []),
    ];
    return chosen;
  }
  return { plan, testCount: unit.length, saveCache: () => graph.save() };
}

/** The processes of a plan, longest first. `weight` counts the processes one step keeps busy. */
export function stepsOf(root, plan) {
  const node = (name, weight, args, cwd = root) => ({ name, weight, run: () => runProcess(process.execPath, args, { cwd }) });
  const steps = [];
  if (plan.suites === 'all' || plan.suites.length) steps.push(node(`conformance${plan.suites === 'all' ? '' : ` (${plan.suites.length} suites)`}`, 2, [RUNNER, ...(plan.suites === 'all' ? [] : [`--suite=${plan.suites.join(',')}`])]));
  const vitest = join(root, 'node_modules/vitest/vitest.mjs');
  for (const [dir, files] of Object.entries(plan.tests)) steps.push(node(`tests ${dir}${files === 'all' ? '' : ` (${files.length} files)`}`, 2, [vitest, 'run', '--pool=forks', '--maxWorkers=2', ...(files === 'all' ? [] : files)], join(root, dir)));
  if (plan.docs === 'build') steps.push(node('docs site build', 1, ['scripts/build-docs.mjs']));
  else if (plan.docs) steps.push(node(`docs pages (${plan.docs.length})`, 1, ['scripts/build-docs.mjs', '--pages', ...plan.docs]));
  if (plan.typecheck === 'all' || plan.typecheck.length) steps.push(node('type checks of tests', 1, ['scripts/build-packages.mjs', '--tests', ...(plan.typecheck === 'all' ? [] : [`--only=${plan.typecheck.join(',')}`])]));
  for (const check of EXTRA_CHECKS) if (plan.extraChecks.includes(check.name)) steps.push({ name: check.name, weight: 2, run: () => runProcess(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'), check.args, { cwd: root }) });
  if (plan.nodeTests.length) steps.push(node(`guard and runner tests (${plan.nodeTests.length} files)`, 1, ['--test', '--test-concurrency=1', ...plan.nodeTests]));
  for (const guard of plan.guards) steps.push(node(posix.basename(guard, '.mjs'), 1, [guard]));
  if (plan.lint.length) steps.push(node('lint', 1, [join(root, 'node_modules/@biomejs/biome/bin/biome'), 'lint', '--no-errors-on-unmatched', ...plan.lint]));
  if (plan.scan.length) steps.push({ name: `content of ${plan.scan.length} new files`, weight: 1, run: () => scanNew(root, plan.scan) });
  return steps;
}

/** The tracked-content rules, applied to files git does not track yet. */
async function scanNew(root, paths) {
  const [{ trackedPublicIdentityFindings }, { trackedPublicVoiceFindings }] = await Promise.all([import('./public-identity.mjs'), import('./public-voice.mjs')]);
  const files = paths.map(path => ({ path, text: readFileSync(join(root, path), 'utf8') }));
  const found = [...trackedPublicIdentityFindings(root, files), ...trackedPublicVoiceFindings(root, files)];
  return { status: found.length ? 1 : 0, stdout: found.map(f => `${f.path}:${f.line}: content policy (${f.rule})`).join('\n'), stderr: '' };
}

/** Run steps side by side within `limit`; a step heavier than the limit runs alone. */
export async function runSteps(steps, { limit = processLimit(), log = console.log } = {}) {
  const waiting = [...steps]; const running = new Set(); let load = 0; let ok = true;
  while (waiting.length || running.size) {
    const i = waiting.findIndex(s => load === 0 || load + s.weight <= limit);
    if (i >= 0) {
      const [step] = waiting.splice(i, 1); const started = performance.now();
      load += step.weight;
      const job = Promise.resolve().then(step.run).catch(error => ({ status: null, error, stdout: '', stderr: '' })).then(result => {
        load -= step.weight; running.delete(job);
        const good = result.status === 0 && !result.error; const time = `${((performance.now() - started) / 1000).toFixed(1)}s`;
        ok &&= good;
        log(`${good ? '[ok]  ' : '[FAIL]'} ${step.name} ${time}`);
        if (!good) log([result.error?.message, result.stdout, result.stderr].filter(Boolean).join('\n').trimEnd());
      });
      running.add(job);
      continue;
    }
    await Promise.race(running);
  }
  return ok;
}

async function main(args) {
  const root = resolve(fileURLToPath(new URL('..', import.meta.url)));
  const known = ['--quick', '--plan']; const base = args.find(a => a.startsWith('--base='))?.slice(7) ?? 'HEAD';
  const unknown = args.filter(a => !known.includes(a) && !a.startsWith('--base='));
  if (unknown.length) { console.error(`Unknown argument: ${unknown.join(' ')}`); return 2; }
  const started = performance.now();
  let plan; let planner;
  if (args.includes('--quick')) {
    const changes = changedFiles(root, base);
    planner = createPlanner(root);
    plan = planner.plan(changes);
    console.log(`${changes.length} changed files since ${base}${plan.everything ? `. Running everything: ${plan.everything}.` : ''}`);
  } else plan = fullPlan(root);
  if (args.includes('--plan')) {
    if (!plan.why) console.log(JSON.stringify(plan, null, 2));
    for (const [check, reason] of plan.why ?? []) console.log(`run ${check} (${reason})`);
    for (const line of plan.notRun) console.log(`not run: ${line}`);
    return 0;
  }
  planner?.saveCache();
  let ok = true;
  if (plan.build) {
    const from = performance.now(); const lines = [];
    const built = buildPackages(root, { log: line => lines.push(line) });
    ok = built.ok;
    console.log(`${ok ? '[ok]  ' : '[FAIL]'} build (${built.written} files written) ${((performance.now() - from) / 1000).toFixed(1)}s`);
    if (!ok) console.log([...lines, ...built.messages].join('\n'));
  }
  // Without a sound build the later steps would test the previous one.
  if (ok) ok = await runSteps(stepsOf(root, plan));
  else console.log('Nothing else ran: the other steps use the build.');
  for (const line of plan.notRun) console.log(`NOT RUN  ${line}`);
  console.log(`${ok ? 'PASS' : 'FAIL'} ${plan.notRun.length ? 'quick check: run `npm run check` before a pull request' : 'full gate'} ${((performance.now() - started) / 1000).toFixed(1)}s`);
  return ok ? 0 : 1;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await main(process.argv.slice(2));
