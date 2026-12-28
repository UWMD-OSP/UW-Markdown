#!/usr/bin/env node
// Differential hunter: the reference Verifier and the Python Verifier, run on
// the same seeded documents, compared field by field.
//
//   node scripts/hunt/hunt.mjs                 short run (bounded by count and deadline)
//   node scripts/hunt/hunt.mjs --long          long run by hand (--seconds, --count, --seed)
//   node scripts/hunt/hunt.mjs --bench         documents per second, command line against workers
//   node scripts/hunt/hunt.mjs --doc 7:1234    print one generated document
//
// Build first: the reference host imports `dist/`.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compareAnswers, normalize, knownSignatures } from './compare.mjs';
import { generateDocument, loadTemplates } from './generate.mjs';
import { COMMANDS, HostPool, ROOT, verifyThroughCommandLine } from './hosts.mjs';
import { runLaws } from './laws.mjs';
import { cloneDocument, documentBytes } from './model.mjs';
import { shrink } from './shrink.mjs';

const LEDGER = join(ROOT, 'scripts/hunt/known-differences.json');
const knownDifferences = () => knownSignatures(JSON.parse(readFileSync(LEDGER, 'utf8')).differences);

function options(argv) {
  const out = { seed: 1, seconds: 120, count: 400, workers: 2, shrink: true, laws: true };
  for (let i = 0; i < argv.length; i++) {
    const [flag, inline] = argv[i].split('=');
    const value = () => inline ?? argv[++i];
    if (flag === '--long') { out.long = true; out.seconds = 1800; out.count = Number.POSITIVE_INFINITY; }
    else if (flag === '--bench') out.bench = true;
    else if (flag === '--no-shrink') out.shrink = false;
    else if (flag === '--no-laws') out.laws = false;
    else if (flag === '--update-ledger') out.updateLedger = true;
    else if (flag === '--doc') out.doc = value();
    else if (flag === '--out') out.out = resolve(value());
    else if (['--seed', '--seconds', '--count', '--workers', '--shrink-tests'].includes(flag)) out[flag.slice(2).replace(/-(.)/g, (_m, c) => c.toUpperCase())] = Number(value());
    else throw new Error(`unknown option ${flag}`);
  }
  return out;
}

const digest = (bytes) => createHash('sha256').update(bytes).digest('hex').slice(0, 16);
const slug = (text) => text.replace(/[^A-Za-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 70).toLowerCase();

/** Per host: does a document that only received verdict-neutral changes answer like its template? */
function neutralDifferences(baseline, answer) {
  const out = [];
  for (const host of ['ts', 'py']) {
    const compared = compareAnswers({ ts: baseline[host], py: answer[host] }, COMMANDS.filter((command) => command !== 'parse'));
    for (const difference of compared.differences)
      out.push({ ...difference, signature: `law unrelated-change [${host}] ${difference.signature.replace(/\bts=/, 'template=').replace(/\bpy=/, 'changed=').replace(/only in ts/, 'only for the template').replace(/only in py/, 'only after the change')}`, host });
  }
  return out;
}

export async function hunt(opts) {
  const templates = loadTemplates(ROOT);
  const pool = new HostPool({ size: opts.workers });
  const causes = new Map();
  const note = (signature, entry) => {
    const cause = causes.get(signature) ?? { signature, count: 0, classes: new Set(), mutations: new Map(), example: null, ...entry.fixed };
    cause.count++;
    cause.classes.add(entry.doc.assetClass);
    for (const mutation of entry.doc.mutations) cause.mutations.set(mutation.name, (cause.mutations.get(mutation.name) ?? 0) + 1);
    // Keep the least-changed, smallest document as the example to shrink.
    const weight = entry.doc.mutations.length * 1e7 + entry.doc.transforms.length * 1e6 + entry.doc.bytes.length;
    if (!cause.example || weight < cause.example.weight) cause.example = { weight, doc: entry.doc, diffs: entry.diffs };
    causes.set(signature, cause);
  };

  const started = performance.now();
  const baselines = new Map();
  await Promise.all(templates.map(async (template) => {
    baselines.set(template.assetClass, await pool.verify(Buffer.from(template.text)));
  }));
  // The tracked examples themselves are the first twelve documents.
  for (const template of templates) {
    const doc = { seed: opts.seed, index: -1, kind: 'template', assetClass: template.assetClass, template, transforms: [], mutations: [], model: template.model, bytes: Buffer.from(template.text) };
    for (const difference of compareAnswers(baselines.get(template.assetClass)).differences)
      note(difference.signature, { doc, diffs: difference.diffs, fixed: { command: difference.command, kind: 'hosts' } });
  }

  const stats = { documents: templates.length, valid: 0, mutants: 0, disagreeing: 0, bytes: 0, hostMs: { ts: 0, py: 0 }, verdicts: new Map() };
  const deadline = started + opts.seconds * 1000;
  let next = 0;
  async function lane() {
    while (next < opts.count && performance.now() < deadline) {
      const doc = generateDocument(templates, opts.seed, next++);
      const answer = await pool.verify(doc.bytes);
      stats.documents++;
      stats.bytes += doc.bytes.length;
      stats[doc.kind === 'valid' ? 'valid' : 'mutants']++;
      for (const host of ['ts', 'py']) for (const result of Object.values(answer[host])) stats.hostMs[host] += result.ms ?? 0;
      const assess = normalize('assess', answer.ts.assess ?? answer.ts['*']);
      const verdict = assess.crash ? 'crash' : assess.refused !== undefined ? `refused ${assess.refused}`
        : `valid=${assess.out.valid} arithmetic=${assess.out.arithmetic}`;
      stats.verdicts.set(verdict, (stats.verdicts.get(verdict) ?? 0) + 1);
      const compared = compareAnswers(answer);
      if (!compared.agree) stats.disagreeing++;
      for (const difference of compared.differences)
        note(difference.signature, { doc, diffs: difference.diffs, fixed: { command: difference.command, kind: 'hosts' } });
      if (doc.kind === 'valid') for (const difference of neutralDifferences(baselines.get(doc.assetClass), answer))
        note(difference.signature, { doc, diffs: difference.diffs, fixed: { command: difference.command, kind: 'law', host: difference.host } });
    }
  }
  await Promise.all(Array.from({ length: opts.workers }, lane));
  const seconds = (performance.now() - started) / 1000;

  // Confirm each cause without the parse cache, then shrink its example.
  // The short run confirms everything but shrinks only what the ledger does not list, within ten seconds.
  const list = [...causes.values()].sort((a, b) => b.count - a.count || a.signature.localeCompare(b.signature));
  const known = knownDifferences();
  const shrinkUntil = opts.long ? Number.POSITIVE_INFINITY : performance.now() + 10000;
  for (const cause of list) {
    const template = baselines.get(cause.example.doc.assetClass);
    const signatures = async (bytes) => {
      const answer = await pool.verify(bytes, { fresh: true, commands: [cause.command] });
      if (cause.kind === 'hosts') return compareAnswers(answer, [cause.command]).signatures;
      return neutralDifferences(template, answer).map((difference) => difference.signature);
    };
    cause.confirmed = (await signatures(cause.example.doc.bytes)).includes(cause.signature);
    cause.minimal = cause.example.doc.bytes;
    if (opts.shrink && cause.confirmed && cause.kind === 'hosts' && (opts.long || !known.has(cause.signature)) && performance.now() < shrinkUntil) {
      const model = cloneDocument(cause.example.doc.model);
      const result = await shrink(model, async (candidate) => (await signatures(documentBytes(candidate))).includes(cause.signature),
        { maxTests: opts.shrinkTests ?? (opts.long ? 1500 : 250) });
      cause.minimal = result.bytes;
      cause.shrinkTests = result.tests;
    }
  }

  const laws = opts.laws ? await runLaws({ templates, pool, seed: opts.seed, budgetSeconds: opts.long ? 240 : 12 }) : null;
  pool.close();
  return { opts, seconds, stats, causes: list, laws, restarts: pool.restarts };
}

function report(result) {
  const { stats, causes, seconds, laws } = result;
  const lines = [];
  lines.push(`documents ${stats.documents} (${stats.valid} unchanged in meaning, ${stats.mutants} mutants) in ${seconds.toFixed(1)} s = ${(stats.documents / seconds).toFixed(1)} documents/s`);
  lines.push(`host time per document: reference ${(stats.hostMs.ts / stats.documents).toFixed(1)} ms, python ${(stats.hostMs.py / stats.documents).toFixed(1)} ms; host restarts ${result.restarts}`);
  lines.push(`documents with any disagreement: ${stats.disagreeing}; distinct differences: ${causes.length}`);
  lines.push(`verdict mix (reference): ${[...stats.verdicts].sort((a, b) => b[1] - a[1]).slice(0, 8).map(([name, count]) => `${name} ×${count}`).join('; ')}`);
  for (const cause of causes) {
    lines.push(`  ${String(cause.count).padStart(5)}  ${cause.signature}${cause.confirmed ? '' : '  (not confirmed without the parse cache)'}`);
    lines.push(`         classes ${cause.classes.size}; smallest ${cause.minimal.length} bytes; mutations ${[...cause.mutations].sort((a, b) => b[1] - a[1]).slice(0, 3).map(([name, n]) => `${name}×${n}`).join(' ') || 'none'}`);
  }
  if (laws) for (const law of laws) {
    lines.push(`law ${law.name}: ${law.checked} checked, ${law.violations.length} violations${law.skipped ? `, ${law.skipped} not applicable` : ''}${law.note ? ` (${law.note})` : ''}`);
    for (const [kind, group] of lawKinds(law)) lines.push(`  ${String(group.length).padStart(5)}  ${kind}   e.g. seed ${group[0].seed} index ${group[0].index}`);
  }
  return lines.join('\n');
}

/** Violations of one law grouped by what went wrong, figures and names left out. */
function lawKinds(law) {
  const kinds = new Map();
  for (const violation of law.violations) {
    const kind = violation.what.replace(/-?\d+(\.\d+)?(e[+-]?\d+)?/gi, 'N').replace(/"[^"]*"/g, '"…"').slice(0, 140);
    kinds.set(kind, [...(kinds.get(kind) ?? []), violation]);
  }
  return [...kinds].sort((a, b) => b[1].length - a[1].length);
}

function save(result, directory) {
  mkdirSync(join(directory, 'documents'), { recursive: true });
  const index = result.causes.map((cause, order) => {
    const file = `documents/${String(order + 1).padStart(3, '0')}-${slug(cause.signature)}.uwx.md`;
    writeFileSync(join(directory, file), cause.minimal);
    return { signature: cause.signature, kind: cause.kind, command: cause.command, count: cause.count, confirmed: cause.confirmed,
      classes: [...cause.classes].sort(), mutations: Object.fromEntries(cause.mutations), minimal: file, minimal_bytes: cause.minimal.length,
      found_in: { seed: cause.example.doc.seed, index: cause.example.doc.index, changes: [...cause.example.doc.transforms, ...cause.example.doc.mutations].map((change) => change.note) },
      first_differences: cause.example.diffs.slice(0, 4) };
  });
  const laws = (result.laws ?? []).map((law) => ({ name: law.name, checked: law.checked, not_applicable: law.skipped, note: law.note,
    violations: lawKinds(law).map(([kind, group], order) => {
      const file = `documents/law-${law.name}-${String(order + 1).padStart(2, '0')}.uwx.md`;
      writeFileSync(join(directory, file), group[0].bytes);
      return { kind, count: group.length, example: file, what: group[0].what, found_in: { seed: group[0].seed, index: group[0].index, changes: group[0].changes } };
    }) }));
  writeFileSync(join(directory, 'report.json'), `${JSON.stringify({ seed: result.opts.seed, seconds: result.seconds, documents: result.stats.documents,
    rate: result.stats.documents / result.seconds, differences: index, laws }, null, 2)}\n`);
  writeFileSync(join(directory, 'report.txt'), `${report(result)}\n`);
}

/** Documents per second: one process per command against the long-running hosts, same documents. */
async function bench(opts) {
  const templates = loadTemplates(ROOT);
  const sample = Array.from({ length: opts.count === Number.POSITIVE_INFINITY ? 12 : opts.count }, (_unused, index) => generateDocument(templates, opts.seed, index));
  let started = performance.now();
  const viaCommandLine = sample.map((doc) => verifyThroughCommandLine(doc.bytes));
  const cliSeconds = (performance.now() - started) / 1000;
  const pool = new HostPool({ size: opts.workers });
  await Promise.all(sample.slice(0, opts.workers).map((doc) => pool.verify(doc.bytes)));
  started = performance.now();
  let viaWorkers;
  const rounds = 5;
  for (let round = 0; round < rounds; round++) viaWorkers = await Promise.all(sample.map((doc) => pool.verify(doc.bytes)));
  const workerSeconds = (performance.now() - started) / 1000 / rounds;
  pool.close();
  // The workers must answer what the command line answers, or the speed is worth nothing.
  let unfaithful = 0;
  sample.forEach((doc, index) => {
    for (const host of ['ts', 'py']) {
      const same = compareAnswers({ ts: viaCommandLine[index][host], py: viaWorkers[index][host] });
      if (!same.agree) { unfaithful++; console.log(`worker differs from command line [${host}] seed ${doc.seed} index ${doc.index}: ${same.signatures.join(' | ')}`); }
    }
  });
  const before = sample.length / cliSeconds;
  const after = sample.length / workerSeconds;
  console.log(`command line: ${sample.length} documents in ${cliSeconds.toFixed(1)} s = ${before.toFixed(3)} documents/s`);
  console.log(`workers (${opts.workers} pairs): ${sample.length} documents in ${workerSeconds.toFixed(2)} s = ${after.toFixed(1)} documents/s`);
  console.log(`ratio ${(after / before).toFixed(0)}x; answers differing between the two paths: ${unfaithful}`);
  return unfaithful ? 1 : 0;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const opts = options(process.argv.slice(2));
  if (opts.doc) {
    const [seed, index] = opts.doc.split(':').map(Number);
    const doc = generateDocument(loadTemplates(ROOT), seed, index);
    process.stderr.write(`${doc.kind} ${doc.assetClass} ${digest(doc.bytes)}\n${[...doc.transforms, ...doc.mutations].map((change) => `  ${change.name}: ${change.note}`).join('\n')}\n`);
    process.stdout.write(doc.bytes);
  } else if (opts.bench) {
    process.exitCode = await bench(opts);
  } else {
    const result = await hunt(opts);
    console.log(report(result));
    if (opts.out) save(result, opts.out);
    const known = knownDifferences();
    const fresh = result.causes.filter((cause) => cause.confirmed && !known.has(cause.signature));
    // A law is broken by a kind of violation the ledger does not list (the leading calculation name is left out).
    const lawName = (law, kind) => `law ${law.name}: ${kind.replace(/^[a-z0-9_]+: /, '')}`;
    const broken = (result.laws ?? []).filter((law) => lawKinds(law).some(([kind]) => !known.has(lawName(law, kind))));
    if (opts.updateLedger) {
      // Adds what this run confirmed; entries already listed keep their notes.
      const listed = JSON.parse(readFileSync(LEDGER, 'utf8')).differences;
      for (const cause of fresh) listed.push({ signature: cause.signature, note: 'undecided' });
      writeFileSync(LEDGER, `${JSON.stringify({ differences: listed.sort((a, b) => a.signature.localeCompare(b.signature)) }, null, 2)}\n`);
    } else if (fresh.length || broken.length) {
      console.log(`\n${fresh.length} difference(s) not in the ledger${broken.length ? `, ${broken.length} law(s) broken` : ''}:`);
      for (const cause of fresh) console.log(`  ${cause.signature}`);
      for (const law of broken) console.log(`  law ${law.name}`);
      process.exitCode = 1;
    }
  }
}
