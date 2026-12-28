// Unit checks of the hunter itself; no host is started here.
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { test } from 'node:test';
import { compareAnswers, knownSignatures } from './compare.mjs';
import { CLASSES, MUTATION_NAMES, bumpAtPlace, bumpLastPlace, generateDocument, loadTemplates, shiftDecimal } from './generate.mjs';
import { ROOT, Worker } from './hosts.mjs';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { parseTree, writeTree } from './jsontree.mjs';
import { documentBytes, parseDocument, rng } from './model.mjs';
import { shrink } from './shrink.mjs';

const templates = loadTemplates(ROOT);
const digest = (bytes) => createHash('sha256').update(bytes).digest('hex');

test('one template per property class, all twelve', () => {
  assert.deepEqual(templates.map((template) => template.assetClass), CLASSES);
  assert.equal(CLASSES.length, 12);
});

test('the same seed always gives the same bytes, and another seed gives others', () => {
  const run = (seed) => Array.from({ length: 60 }, (_unused, index) => digest(generateDocument(templates, seed, index).bytes));
  assert.deepEqual(run(11), run(11));
  assert.notDeepEqual(run(11), run(12));
  // A document does not depend on the ones generated before it.
  assert.equal(digest(generateDocument(templates, 11, 37).bytes), run(11)[37]);
});

test('every class and every mutation kind appears, with one to three mutations per mutant', () => {
  const docs = Array.from({ length: 600 }, (_unused, index) => generateDocument(templates, 5, index));
  assert.deepEqual([...new Set(docs.map((doc) => doc.assetClass))].sort(), [...CLASSES].sort());
  const used = new Set(docs.flatMap((doc) => doc.mutations.map((mutation) => mutation.name)));
  assert.deepEqual([...used].sort(), [...MUTATION_NAMES].sort());
  for (const doc of docs) {
    if (doc.kind === 'valid') assert.equal(doc.mutations.length, 0);
    else assert.ok(doc.mutations.length >= 1 && doc.mutations.length <= 3, `${doc.index}: ${doc.mutations.length}`);
  }
  assert.ok(docs.some((doc) => doc.kind === 'valid') && docs.some((doc) => doc.kind === 'mutant'));
});

test('the tree keeps number spellings, member order and repeated names', () => {
  const text = '{"a":1.510,"b":[1e3,-0.0,{"a":null}],"a":"x","big":123456789012345678901234567890}';
  assert.equal(writeTree(parseTree(text), { indent: 0 }), text);
  assert.throws(() => parseTree('{"a":1,}'), SyntaxError);
});

test('a template model writes back the same record', () => {
  for (const template of templates) {
    const again = parseDocument(documentBytes(template.model).toString('utf8'));
    assert.equal(documentBytes(again).toString('utf8'), documentBytes(template.model).toString('utf8'), template.file);
    assert.deepEqual(again.fm, template.model.fm);
  }
});

test('decimal spellings move exactly', () => {
  assert.equal(shiftDecimal('0.0542', 2), '5.42');
  assert.equal(shiftDecimal('5.42', -2), '0.0542');
  assert.equal(shiftDecimal('-48000000', -3), '-48000.000'); // every stated digit is kept
  assert.equal(shiftDecimal('1.5', 0), '1.5');
  assert.equal(bumpLastPlace('1.514', 1), '1.515');
  assert.equal(bumpLastPlace('0.999', 1), '1.000');
  assert.equal(bumpLastPlace('0.0001', -1), '0.0000');
  assert.equal(bumpLastPlace('100', -1), '99');
  assert.equal(bumpAtPlace('117.0731707317', 1, 2), '117.0831707317');
  assert.equal(bumpAtPlace('0.05', -10, 2), '-0.05');
  assert.equal(bumpAtPlace('1.5', 1, 3), null);
  assert.equal(bumpLastPlace('1e3', 1), null);
});

const answer = (ts, py) => ({ ts, py });
const ok = (out, exit = 0) => ({ exit, out });

test('the comparer ignores narrative and order, and names what differs', () => {
  const issue = (code, extra = {}) => ({ code, severity: 'error', section: 'property', field: 'x', ...extra });
  const same = compareAnswers(answer(
    { validate: ok({ issues: [issue('A-01', { message: 'one' }), issue('B-02')] }) },
    { validate: ok({ issues: [issue('B-02'), issue('A-01', { message: 'other words' })] }) }), ['validate']);
  assert.equal(same.agree, true);

  const missing = compareAnswers(answer({ validate: ok({ issues: [issue('A-01')] }) }, { validate: ok({ issues: [] }) }), ['validate']);
  assert.deepEqual(missing.signatures, ['validate /out/issues/* A-01/error only in ts']);

  // A duplicate is as significant as an omission.
  const twice = compareAnswers(answer({ validate: ok({ issues: [issue('A-01'), issue('A-01')] }) }, { validate: ok({ issues: [issue('A-01')] }) }), ['validate']);
  assert.equal(twice.agree, false);

  const state = compareAnswers(answer(
    { 'verify-metrics': ok({ evidence: [{ id: 'ltv', path: 'quick_metrics.ltv', state: 'verified', computed: 0.5 }] }) },
    { 'verify-metrics': ok({ evidence: [{ id: 'ltv', path: 'quick_metrics.ltv', state: 'failed', computed: 0.6 }] }) }), ['verify-metrics']);
  assert.deepEqual(state.signatures.sort(), ['verify-metrics /out/evidence/*/computed ts=number py=number', 'verify-metrics /out/evidence/*/state ts="verified" py="failed"']);
});

test('the comparer reports a source one host cannot read once, and a crash as a crash', () => {
  const refusal = compareAnswers(answer(
    { parse: { exit: 1, refused: 'SOURCE_BLOCK_MALFORMED' }, validate: { exit: 1, refused: 'SOURCE_BLOCK_MALFORMED' } },
    { parse: ok({ frontmatter: {} }), validate: ok({ issues: [] }) }), ['parse', 'validate']);
  assert.deepEqual(refusal.signatures, ['source: ts refused SOURCE_BLOCK_MALFORMED, py accepted']);

  const agreeRefusal = compareAnswers(answer(
    { parse: { exit: 1, refused: 'SOURCE_BLOCK_MALFORMED' } }, { parse: ok({ error: { code: 'SOURCE_BLOCK_MALFORMED', message: 'words' } }, 1) }), ['parse']);
  assert.equal(agreeRefusal.agree, true);

  const crash = compareAnswers(answer({ parse: { crash: 'TypeError: bad thing 12' } }, { parse: ok({}) }), ['parse']);
  assert.deepEqual(crash.signatures, ['crash in ts: TypeError: bad thing N']);
  const internal = compareAnswers(answer({ validate: ok({ issues: [] }) }, { validate: ok({ error: { message: 'Internal validation failure: boom' } }, 2) }), ['validate']);
  assert.match(internal.signatures[0], /^crash in py:/);
});

test('the shrinker keeps only what the difference needs', async () => {
  const model = parseDocument(templates[0].text);
  // The "difference": the record states a cap rate in its valuation section.
  const still = (candidate) => /"going_in_cap_rate"/.test(documentBytes(candidate).toString('utf8'));
  const result = await shrink(model, still, { maxTests: 2000 });
  const text = result.bytes.toString('utf8');
  assert.ok(text.length < 200, `${text.length} bytes left`);
  assert.match(text, /uw:section=valuation/);
  assert.ok(still(result.model));
});

test('the random source is stable across runs', () => {
  const r = rng(42, 7);
  assert.deepEqual([r.int(1000), r.int(1000), r.int(1000)], [rng(42, 7).int(1000), (() => { const s = rng(42, 7); s.int(1000); return s.int(1000); })(), (() => { const s = rng(42, 7); s.int(1000); s.int(1000); return s.int(1000); })()]);
  assert.notEqual(rng(42, 7).next(), rng(42, 8).next());
});

function simulatedWorker(timeoutMs) {
  const children = [];
  const worker = new Worker('synthetic', timeoutMs, () => {
    const child = new EventEmitter();
    child.stdin = new PassThrough(); child.stdout = new PassThrough(); child.stderr = new PassThrough();
    child.kill = () => queueMicrotask(() => child.emit('exit', null, 'SIGTERM'));
    children.push(child);
    return child;
  });
  return { worker, children };
}
async function bounded(promise) {
  let timer;
  try { return await Promise.race([promise, new Promise((_, reject) => { timer = setTimeout(() => reject(new Error('request remained unresolved')), 150); })]); }
  finally { clearTimeout(timer); }
}
for (const cause of ['exit', 'timeout']) test(`a worker ${cause} settles the interrupted request and restarts`, async () => {
  const { worker, children } = simulatedWorker(cause === 'exit' ? 1000 : 10);
  try {
    const request = worker.run(0, 'synthetic', 'synthetic.uwx.md', ['parse']);
    if (cause === 'exit') children[0].emit('exit', 1);
    const result = await bounded(request);
    assert.match(result['*'].crash, cause === 'exit' ? /host process ended/ : /time limit/);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(worker.restarts, 1);
    const next = worker.run(1, 'synthetic', 'synthetic.uwx.md', ['parse']);
    children[1].stdout.write(`${JSON.stringify({ results: { parse: { exit: 0, out: {} } } })}\n`);
    assert.deepEqual(await bounded(next), { parse: { exit: 0, out: {} } });
  } finally { worker.close(); if (worker.pending) clearTimeout(worker.pending.timer); }
});

test('unresolved ledger observations cannot suppress new disagreements', () => {
  const ledger = JSON.parse(readFileSync(new URL('./known-differences.json', import.meta.url), 'utf8')).differences;
  assert.equal(ledger.length, 277);
  assert.equal(ledger.filter(entry => entry.suppress === false).length, 58);
  assert.ok(ledger.every(entry => entry.note !== 'undecided'));
  assert.deepEqual([...knownSignatures([{ signature: 'broad', suppress: false }, { signature: 'precise' }])], ['precise']);
});
test('resolved BOM precision differences are absent from the ledger', () => {
  const ledger = JSON.parse(readFileSync(new URL('./known-differences.json', import.meta.url), 'utf8')).differences;
  const signatures = new Set(ledger.map(entry => entry.signature));
  for (const tail of [
    'comparison ts=absent py=number',
    'computed ts=null py=number',
    'reason ts="REQ-06" py=absent',
    'state ts="unverifiable" py="verified"',
    'stated_decimals ts=absent py=number',
  ]) assert.equal(signatures.has(`verify-metrics /out/evidence/*/${tail}`), false, tail);
});
test('assessment numeric signatures identify both checks and actual values', () => {
  const compare = (check, value) => compareAnswers(answer(
    { assess: ok({ checks: [{ check, path: 'synthetic.value', computed: value }] }) },
    { assess: ok({ checks: [{ check, path: 'synthetic.value', computed: 2 }] }) }), ['assess']).signatures;
  assert.notDeepEqual(compare('a', 1), compare('b', 1));
  assert.notDeepEqual(compare('a', 1), compare('a', 3));
});
test('short hunt documentation discloses both stopping bounds', () => {
  const text = readFileSync(new URL('./README.md', import.meta.url), 'utf8');
  assert.match(text, /count and (?:a )?deadline/);
  assert.doesNotMatch(text, /verifies a fixed number/);
  assert.doesNotMatch(text + readFileSync(new URL('./hunt.mjs', import.meta.url), 'utf8'), /under a minute/);
});
