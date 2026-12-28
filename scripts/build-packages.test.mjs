import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildPackages, workspacePackages } from './build-packages.mjs';

const tsc = resolve(dirname(fileURLToPath(import.meta.url)), '../node_modules/typescript/bin/tsc');
const options = { target: 'ES2022', module: 'NodeNext', moduleResolution: 'NodeNext', rootDir: 'src', outDir: 'dist', declaration: true, sourceMap: true, strict: true, types: [] };
let root;
const put = (path, text) => { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), typeof text === 'string' ? text : JSON.stringify(text)); };
const get = path => readFileSync(join(root, path), 'utf8');
const build = (extra = {}) => buildPackages(root, { log: () => {}, ...extra });
const VALUE = 'export function value(): number { return 1; }\n';

before(() => {
  root = realpathSync(mkdtempSync(join(tmpdir(), 'uwmd-build-')));
  put('package.json', { private: true, workspaces: ['packages/low', 'packages/*'] });
  for (const [dir, name] of [['low', '@fixture/low'], ['high', '@fixture/high']]) {
    put(`packages/${dir}/package.json`, { name, version: '0.0.1', type: 'module', exports: { '.': { import: './dist/index.js', types: './dist/index.d.ts' } }, scripts: { build: 'tsc', 'typecheck:tests': 'tsc -p tsconfig.test.json' } });
    put(`packages/${dir}/tsconfig.json`, { compilerOptions: options, include: ['src/**/*'], exclude: ['src/**/*.test.ts'] });
    put(`packages/${dir}/tsconfig.test.json`, { extends: './tsconfig.json', compilerOptions: { noEmit: true, declaration: false, sourceMap: false }, include: ['src/**/*'], exclude: ['dist'] });
    mkdirSync(join(root, 'node_modules/@fixture'), { recursive: true });
    symlinkSync(join(root, 'packages', dir), join(root, 'node_modules/@fixture', dir), 'junction');
  }
  put('packages/low/src/value.ts', VALUE);
  put('packages/low/src/index.ts', "export * from './value.js';\n");
  put('packages/high/src/index.ts', "import { value } from '@fixture/low';\nexport const twice: number = value() * 2;\n");
  put('packages/high/src/index.test.ts', "import { twice } from './index.js';\nexport const seen: number = twice;\n");
});
after(() => {
  assert.equal(dirname(root), realpathSync(tmpdir()));
  rmSync(root, { recursive: true, force: true });
});

test('packages keep the listed workspace order, once each', () => {
  assert.deepEqual(workspacePackages(root).map(p => p.dir), ['packages/low', 'packages/high']);
});

test('a clean build writes what tsc writes, byte for byte, and a repeat writes nothing', () => {
  const first = build();
  assert.equal(first.ok, true, first.messages.join('\n'));
  const files = readdirSync(join(root, 'packages/low/dist')).sort();
  assert.deepEqual(files, ['index.d.ts', 'index.js', 'index.js.map', 'value.d.ts', 'value.js', 'value.js.map']);
  const run = spawnSync(process.execPath, [tsc, '-p', 'packages/low', '--outDir', join(root, 'plain')], { cwd: root, encoding: 'utf8' });
  assert.equal(run.status, 0, run.stdout);
  for (const file of files.filter(f => !f.endsWith('.map'))) assert.equal(get(`packages/low/dist/${file}`), get(`plain/${file}`), file);
  assert.equal(build().written, 0);
});

test('a body edit rewrites that file only', () => {
  put('packages/low/src/value.ts', 'export function value(): number { return 3; }\n');
  const result = build();
  assert.equal(result.ok, true);
  assert.match(get('packages/low/dist/value.js'), /return 3/);
  assert.deepEqual(result.files.filter(f => f.endsWith('.js')), ['packages/low/dist/value.js']);
});

test('an error is reported again on every run until it is repaired, also across packages', () => {
  put('packages/low/src/value.ts', "export function value(): string { return 'one'; }\n");
  for (let run = 0; run < 2; run++) {
    const result = build();
    assert.equal(result.ok, false);
    assert.match(result.messages.join('\n'), /packages\/high\/src\/index\.ts/);
  }
  put('packages/low/src/value.ts', VALUE);
  assert.equal(build().ok, true);
});

test('a changed or missing output is written again, whatever the cache remembers', () => {
  put('packages/low/dist/value.js', 'export function value() { return 99; }\n');
  assert.equal(build().ok, true);
  assert.match(get('packages/low/dist/value.js'), /return 1/);
  rmSync(join(root, 'packages/low/dist/index.d.ts'));
  assert.equal(build().ok, true);
  assert.ok(existsSync(join(root, 'packages/low/dist/index.d.ts')));
});

test('the output of a deleted source goes with it; a file no source explains is an error', () => {
  put('packages/low/src/extra.ts', 'export const extra = 1;\n');
  assert.equal(build().ok, true);
  assert.ok(existsSync(join(root, 'packages/low/dist/extra.js')));
  rmSync(join(root, 'packages/low/src/extra.ts'));
  assert.equal(build().ok, true);
  assert.equal(existsSync(join(root, 'packages/low/dist/extra.js')), false);
  put('packages/low/dist/stray.js', 'export const stray = 1;\n');
  const result = build();
  assert.equal(result.ok, false);
  assert.match(result.messages.join('\n'), /packages\/low\/dist\/stray\.js/);
  assert.ok(existsSync(join(root, 'packages/low/dist/stray.js')), 'an unexplained file is reported, never deleted');
  rmSync(join(root, 'packages/low/dist/stray.js'));
});

test('test files are checked in their own mode, and only there', () => {
  assert.equal(build({ tests: true }).ok, true);
  put('packages/high/src/index.test.ts', "import { twice } from './index.js';\nexport const seen: string = twice;\n");
  assert.equal(build().ok, true);
  const result = build({ tests: true });
  assert.equal(result.ok, false);
  assert.match(result.messages.join('\n'), /index\.test\.ts/);
  assert.equal(build({ tests: true, only: ['packages/low'] }).ok, true);
});

test('a build script this builder does not know is refused, not skipped', () => {
  const path = 'packages/high/package.json';
  const original = get(path);
  put(path, original.replace('"build":"tsc"', '"build":"tsc && other"'));
  assert.throws(() => build(), /packages\/high.*tsc && other/);
  put(path, original);
});
