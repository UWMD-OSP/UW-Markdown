// Path strings here are fixtures: they name files of temporary repositories.
import assert from 'node:assert/strict';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { createGraph } from './affected.mjs';

/** Write a small repository and ask which of `entries` a change to `file` affects. */
function repo(files, run) {
  const root = mkdtempSync(join(tmpdir(), 'uwmd-affected-'));
  try {
    const all = {
      'packages/a/package.json': JSON.stringify({ name: '@uwmd/a', exports: { '.': { import: './dist/index.js' }, './cli': './dist/cli.js' } }),
      'packages/b/package.json': JSON.stringify({ name: '@uwmd/b', exports: { '.': { import: './dist/index.js' } } }),
      ...files,
    };
    for (const [path, text] of Object.entries(all)) {
      mkdirSync(dirname(join(root, path)), { recursive: true });
      writeFileSync(join(root, path), text);
    }
    const graph = createGraph(root, Object.keys(all));
    return run((entry, file) => graph.reach(entry).affectedBy(file));
  } finally { rmSync(root, { recursive: true, force: true }); }
}

test('a named import through barrels and packages reaches only the module that owns the name', () => repo({
  'packages/a/src/index.ts': "export { one } from './one.js';\nexport { two } from './two.js';\n",
  'packages/a/src/one.ts': "import { deep } from './deep.js';\nexport const one = deep;\n",
  'packages/a/src/deep.ts': 'export const deep = 1;\n',
  'packages/a/src/two.ts': 'export const two = 2;\n',
  'packages/b/src/index.ts': "export * from '@uwmd/a';\nexport { two } from './mine.js';\n",
  'packages/b/src/mine.ts': 'export const two = 3;\n',
  'packages/b/src/one.test.ts': "import { one } from './index.js';\none;\n",
  'packages/b/src/two.test.ts': "import { two } from './index.js';\ntwo;\n",
  'packages/b/src/all.test.ts': "import * as api from './index.js';\napi;\n",
  'packages/b/src/type.test.ts': "import type { one } from './index.js';\nexport type T = typeof one;\n",
}, hit => {
  for (const file of ['one', 'deep', 'index']) assert.equal(hit('packages/b/src/one.test.ts', `packages/a/src/${file}.ts`), true, file);
  assert.equal(hit('packages/b/src/one.test.ts', 'packages/a/src/two.ts'), false);
  assert.equal(hit('packages/b/src/two.test.ts', 'packages/b/src/mine.ts'), true, 'an explicit export shadows a star export');
  assert.equal(hit('packages/b/src/two.test.ts', 'packages/a/src/two.ts'), false);
  for (const file of ['a/src/two.ts', 'a/src/deep.ts', 'b/src/mine.ts']) assert.equal(hit('packages/b/src/all.test.ts', `packages/${file}`), true, file);
  assert.equal(hit('packages/b/src/type.test.ts', 'packages/a/src/one.ts'), false, 'a type import runs nothing');
}));

test('an import of a deleted file and a local name in a mixed module are followed', () => repo({
  'packages/a/src/mixed.ts': "import { gone } from './gone.js';\nexport { two } from './two.js';\nexport function own() { return gone; }\n",
  'packages/a/src/two.ts': 'export const two = 2;\n',
  'packages/a/src/own.test.ts': "import { own } from './mixed.js';\nown();\n",
}, hit => {
  assert.equal(hit('packages/a/src/own.test.ts', 'packages/a/src/gone.ts'), true);
  assert.equal(hit('packages/a/src/own.test.ts', 'packages/a/src/two.ts'), false);
}));

test('paths are evaluated from directories, constants, templates and joins', () => repo({
  'conformance/calc/one/input.json': '{}', 'conformance/lite/x.md': '', 'examples/deal-1.md': '', 'examples/other.md': '',
  'spec/a.md': '', 'spec/b.md': '',
  'packages/a/src/paths.test.ts': `import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
const here = dirname(fileURLToPath(import.meta.url));
const ROOT = resolve(here, '../../..');
const CORPUS = join(ROOT, 'conformance');
export const a = (name: string) => join(CORPUS, 'calc', name, 'input.json');
export const b = (n: number) => \`../../examples/deal-\${n}.md\`;
export const c = new URL('../../../spec/a.md', import.meta.url);
`,
  'packages/a/src/literal.test.ts': "const read = (p: string) => p;\nread('spec/b.md'); read('conformance');\n",
}, hit => {
  const t = 'packages/a/src/paths.test.ts';
  assert.equal(hit(t, 'conformance/calc/one/input.json'), true);
  assert.equal(hit(t, 'conformance/calc/new/input.json'), true, 'a file that did not exist before');
  assert.equal(hit(t, 'conformance/lite/x.md'), false, 'the constant alone is not a use of the whole directory');
  assert.equal(hit(t, 'examples/deal-1.md'), true);
  assert.equal(hit(t, 'examples/other.md'), false);
  assert.equal(hit(t, 'spec/a.md'), true);
  assert.equal(hit(t, 'spec/b.md'), false);
  assert.equal(hit('packages/a/src/literal.test.ts', 'spec/b.md'), true);
  assert.equal(hit('packages/a/src/literal.test.ts', 'conformance/lite/x.md'), true);
}));

test('a name means its nearest declaration, however often it is declared', () => repo({
  'conformance/zeta/x.json': '{}', 'conformance/other/x.json': '{}', 'conformance/d1/x.json': '{}',
  'packages/a/src/scopes.test.ts': [
    "const DIR = 'conformance';",
    ...Array.from({ length: 12 }, (_, i) => `export function f${i}() { const dir = join(DIR, 'd${i}'); return read(dir); }`),
    "export function last() { const dir = join(DIR, 'zeta'); return read(dir); }",
    'export function given(dir: string) { return read(dir); }',
    'export function loop(all: string[]) { for (const dir of all) read(dir); }',
  ].join('\n'),
}, hit => {
  for (const name of ['zeta', 'd1']) assert.equal(hit('packages/a/src/scopes.test.ts', `conformance/${name}/x.json`), true, name);
  assert.equal(hit('packages/a/src/scopes.test.ts', 'conformance/other/x.json'), false);
}));

test('a path joined to a folder variable lies below that folder', () => repo({
  'docs/x.md': '', 'conformance/m/x.json': '{}',
  'packages/a/src/below.test.ts': "for (const n of readdirSync('conformance')) one(join('conformance', n));\nfunction one(scenarioDir) { return join(scenarioDir, 'docs', 'x.md'); }\n",
  'packages/a/src/root.test.ts': "export const one = (root) => join(root, 'docs', 'x.md');\n",
}, hit => {
  assert.equal(hit('packages/a/src/below.test.ts', 'docs/x.md'), false);
  assert.equal(hit('packages/a/src/below.test.ts', 'conformance/m/x.json'), true);
  assert.equal(hit('packages/a/src/root.test.ts', 'docs/x.md'), true);
}));

test('a word in a sentence is not a path, and naming a package folder runs none of its tests', () => repo({
  'conformance/x.json': '{}',
  'packages/a/src/x.test.ts': "'conformance/x.json';\n",
  'packages/b/src/word.test.ts': "throw new Error('Unknown conformance target');\n",
  'packages/b/src/names.test.ts': 'const name = process.argv[2];\nexport const dir = `packages/${name}/package.json`;\n',
}, hit => {
  assert.equal(hit('packages/b/src/word.test.ts', 'conformance/x.json'), false);
  assert.equal(hit('packages/b/src/names.test.ts', 'packages/a/package.json'), true);
  assert.equal(hit('packages/b/src/names.test.ts', 'conformance/x.json'), false);
}));

test('a started program counts with everything it loads, by source or by built path', () => repo({
  'packages/a/bin/tool.mjs': "import '@uwmd/a/cli';\n",
  'packages/a/src/cli.ts': "import { run } from './run.js';\nrun();\n",
  'packages/a/src/run.ts': 'export const run = () => {};\n',
  'packages/a/src/other.ts': 'export const other = 1;\n',
  'packages/b/src/spawn.test.ts': "import { join } from 'node:path';\nspawnSync('node', [join(root, 'packages/a/bin/tool.mjs')]);\n",
  'packages/b/src/built.test.ts': "const x = '../../a/dist/cli.js';\nx;\n",
  'scripts/x.mjs': "await import('../packages/a/dist/run.js');\n",
}, hit => {
  for (const entry of ['packages/b/src/spawn.test.ts', 'packages/b/src/built.test.ts', 'scripts/x.mjs']) {
    assert.equal(hit(entry, 'packages/a/src/run.ts'), true, entry);
    assert.equal(hit(entry, 'packages/a/src/other.ts'), false, entry);
  }
}));

test('a module that lists its own directory depends on that directory', () => repo({
  'packages/a/src/list.test.ts': "import { readdirSync } from 'node:fs';\nreaddirSync(new URL('.', import.meta.url));\n",
  'packages/a/src/sub/new.ts': 'export {};\n',
  'packages/b/src/x.ts': 'export {};\n',
}, hit => {
  assert.equal(hit('packages/a/src/list.test.ts', 'packages/a/src/sub/new.ts'), true);
  assert.equal(hit('packages/a/src/list.test.ts', 'packages/b/src/x.ts'), false);
}));

test('suites of a dispatch table are separate entries', () => {
  const files = {
    'packages/a/package.json': JSON.stringify({ name: '@uwmd/a', exports: { '.': './dist/index.js' } }),
    'packages/a/src/index.ts': "export { one } from './one.js';\nexport { two } from './two.js';\n",
    'packages/a/src/one.ts': 'export const one = 1;\n', 'packages/a/src/two.ts': 'export const two = 2;\n',
    'conformance/alpha/x.json': '{}', 'conformance/beta/x.json': '{}',
    'scripts/run.mjs': `import { join, resolve } from 'node:path';
import { one, two } from '../packages/a/dist/index.js';
const ROOT = resolve(import.meta.dirname, '..');
const DIR = join(ROOT, 'conformance');
function helper(name) { return join(DIR, 'alpha', name, one); }
async function runBeta() { return [two, join(DIR, 'beta')]; }
const dispatch = { alpha: async () => { helper('x'); }, 'beta-suite': async () => { await runBeta(); } };
dispatch;
`,
  };
  const root = mkdtempSync(join(tmpdir(), 'uwmd-affected-'));
  try {
    for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); }
    const suites = createGraph(root, Object.keys(files)).members('scripts/run.mjs', 'dispatch');
    assert.deepEqual([...suites.keys()], ['alpha', 'beta-suite']);
    const hits = file => [...suites].filter(([, reach]) => reach.affectedBy(file)).map(([name]) => name);
    assert.deepEqual(hits('packages/a/src/one.ts'), ['alpha']);
    assert.deepEqual(hits('packages/a/src/two.ts'), ['beta-suite']);
    assert.deepEqual(hits('conformance/alpha/new/x.json'), ['alpha']);
    assert.deepEqual(hits('conformance/beta/x.json'), ['beta-suite']);
    assert.deepEqual(hits('scripts/run.mjs'), ['alpha', 'beta-suite']);
  } finally { rmSync(root, { recursive: true, force: true }); }
});
