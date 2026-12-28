#!/usr/bin/env node
// Build every workspace package, or type-check its tests, in one process.
//
//   node scripts/build-packages.mjs                 `tsc` in each package
//   node scripts/build-packages.mjs --tests         `tsc -p tsconfig.test.json`
//   ... --only=packages/uwmd-core,...               those packages only
//   ... --clean                                     ignore the cache
//
// The output is what `tsc` writes. TypeScript's own incremental state decides
// what to check and write again; it hashes every input on every run, so no
// result is assumed. This file adds what that state does not see: each output
// must still be the bytes that were written (else the package is built from
// nothing), an output whose source is gone is removed, and a file in dist/ that
// no source explains is an error, because a clean checkout would not have it.
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ts = createRequire(new URL('../packages/uwmd-core/package.json', import.meta.url))('typescript');
const MODES = { build: { script: 'build', command: 'tsc', config: 'tsconfig.json' }, tests: { script: 'typecheck:tests', command: 'tsc -p tsconfig.test.json', config: 'tsconfig.test.json' } };
const sha = text => createHash('sha256').update(text).digest('hex');
const slash = path => path.replaceAll('\\', '/');

/** Workspace packages in `npm --workspaces` order: listed patterns first, no repeats. */
export function workspacePackages(root) {
  const dirs = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).workspaces.flatMap(pattern => {
    if (!pattern.includes('*')) return [pattern];
    if (!/^[^*]+\/\*$/.test(pattern)) throw new Error(`Unsupported workspace pattern: ${pattern}`);
    const parent = pattern.slice(0, -2);
    return readdirSync(join(root, parent), { withFileTypes: true }).filter(e => e.isDirectory()).map(e => `${parent}/${e.name}`).sort();
  });
  return [...new Set(dirs)].filter(dir => existsSync(join(root, dir, 'package.json')))
    .map(dir => ({ dir, manifest: JSON.parse(readFileSync(join(root, dir, 'package.json'), 'utf8')) }));
}

function filesUnder(dir) {
  if (!existsSync(dir)) return [];
  return readdirSync(dir, { withFileTypes: true, recursive: true }).filter(e => e.isFile()).map(e => join(e.parentPath ?? e.path, e.name));
}

const readRecord = path => { try { return JSON.parse(readFileSync(path, 'utf8')); } catch { return null; } };

export function buildPackages(root, { tests = false, only, clean = false, log = console.log } = {}) {
  const mode = tests ? MODES.tests : MODES.build;
  // TypeScript compares paths as text and writes them with forward slashes.
  const cache = slash(join(root, 'node_modules/.cache/uwmd-build'));
  mkdirSync(cache, { recursive: true });
  const packages = workspacePackages(root).filter(({ dir, manifest }) => {
    const script = manifest.scripts?.[mode.script];
    if (script !== undefined && script !== mode.command) throw new Error(`${dir}: unknown ${mode.script} script "${script}"; scripts/build-packages.mjs runs "${mode.command}"`);
    return script !== undefined && (!only || only.includes(dir));
  });
  const messages = []; const files = []; let ok = true;
  const declarations = new Map(); // .d.ts files parse once for all packages
  const formatHost = { getCanonicalFileName: f => f, getCurrentDirectory: () => root, getNewLine: () => '\n' };

  for (const { dir } of packages) {
    const started = performance.now();
    const base = slash(join(root, dir));
    const state = `${cache}/${dir.replaceAll('/', '+')}.${tests ? 'tests' : 'build'}`;
    const stateFile = `${state}.tsbuildinfo`; const recordFile = `${state}.outputs.json`;
    const record = clean ? null : readRecord(recordFile);
    const intact = record && Object.entries(record).every(([path, digest]) => existsSync(join(base, path)) && sha(readFileSync(join(base, path))) === digest);
    if (!intact) rmSync(stateFile, { force: true });

    const problems = [];
    const parsed = ts.getParsedCommandLineOfConfigFile(`${base}/${mode.config}`, { incremental: true, tsBuildInfoFile: stateFile },
      { ...ts.sys, getCurrentDirectory: () => base, onUnRecoverableConfigFileDiagnostic: d => problems.push(d) });
    const outputs = { ...record };
    if (parsed) {
      const host = ts.createIncrementalCompilerHost(parsed.options);
      host.getCurrentDirectory = () => base;
      const read = host.getSourceFile;
      host.getSourceFile = (name, version, ...rest) => {
        if (!name.endsWith('.d.ts')) return read.call(host, name, version, ...rest);
        const key = `${name}\0${JSON.stringify(version)}`;
        if (!declarations.has(key)) declarations.set(key, read.call(host, name, version, ...rest));
        return declarations.get(key);
      };
      const write = host.writeFile;
      host.writeFile = (name, text, bom, ...rest) => {
        write.call(host, name, text, bom, ...rest);
        if (resolve(name) === resolve(stateFile)) return;
        const path = slash(relative(base, name));
        outputs[path] = sha(readFileSync(name));
        files.push(`${dir}/${path}`);
        // A package later in the order must see this file, not an earlier parse.
        for (const key of declarations.keys()) if (resolve(key.split('\0')[0]) === resolve(name)) declarations.delete(key);
      };
      const program = ts.createIncrementalProgram({ rootNames: parsed.fileNames, options: parsed.options, projectReferences: parsed.projectReferences, configFileParsingDiagnostics: ts.getConfigFileParsingDiagnostics(parsed), host });
      problems.push(...program.getConfigFileParsingDiagnostics(), ...program.getOptionsDiagnostics(), ...program.getSyntacticDiagnostics(),
        ...program.getGlobalDiagnostics(), ...program.getSemanticDiagnostics(), ...program.emit().diagnostics);

      if (!tests) {
        const expected = new Set(parsed.fileNames.filter(f => !f.endsWith('.d.ts')).flatMap(f => ts.getOutputFileNames(parsed, f, false)).map(f => slash(relative(base, f))));
        for (const file of filesUnder(parsed.options.outDir)) {
          const path = slash(relative(base, file));
          if (expected.has(path)) continue;
          if (record?.[path] === sha(readFileSync(file))) rmSync(file); // ours, and its source is gone
          else { ok = false; messages.push(`${dir}/${path}: no source produces this file; a clean checkout would not have it. Remove it.`); }
        }
        for (const path of Object.keys(outputs)) if (!expected.has(path)) delete outputs[path];
        for (const path of expected) if (!(path in outputs)) { ok = false; messages.push(`${dir}/${path}: expected output was not written`); }
      }
    }
    const unique = ts.sortAndDeduplicateDiagnostics(problems).filter(d => d.category === ts.DiagnosticCategory.Error);
    if (unique.length || !parsed) { ok = false; messages.push(ts.formatDiagnostics(unique, formatHost).trim()); }
    writeFileSync(recordFile, JSON.stringify(outputs));
    log(`${unique.length ? '[FAIL]' : '[ok]  '} ${dir} ${mode.script} ${((performance.now() - started) / 1000).toFixed(2)}s`);
  }
  return { ok, messages, files, written: files.length, packages: packages.map(p => p.dir) };
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = process.argv.slice(2);
  const unknown = args.filter(a => a !== '--tests' && a !== '--clean' && !a.startsWith('--only='));
  if (unknown.length) { console.error(`Unknown argument: ${unknown.join(' ')}`); process.exit(2); }
  const only = args.find(a => a.startsWith('--only='))?.slice(7).split(',').filter(Boolean);
  const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');
  const result = buildPackages(root, { tests: args.includes('--tests'), clean: args.includes('--clean'), only });
  for (const message of result.messages) console.error(message);
  console.log(`${result.packages.length} packages, ${result.written} files written`);
  process.exitCode = result.ok ? 0 : 1;
}
