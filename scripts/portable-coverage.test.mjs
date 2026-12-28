// Portable coverage by owner: no optional-profile check may be silently left out.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { existsSync, readFileSync, readdirSync } from 'node:fs';
import { corpus, key, portableReference, ADAPTER_OPERATIONS } from './conformance-targets.mjs';
import { NOT_PORTABLE, CONVERTED_PROFILES } from './portable-profile-cases.mjs';
import { OPERATIONS } from '../conformance/runner/reference-adapter.mjs';

const root = new URL('../', import.meta.url);
const read = (path) => readFileSync(new URL(path, root), 'utf8');
const cases = readdirSync(new URL('conformance/runner/cases/', root)).map((f) => JSON.parse(read(`conformance/runner/cases/${f}`)));
const covered = new Set(cases.map((c) => { const r = portableReference(...c.id.split('__').slice(1)); return key(r.suite, r.scenario); }));
const reasonFor = (c) => NOT_PORTABLE.filter((r) => r.suite === c.suite && r.scenario.test(c.scenario));

for (const profile of CONVERTED_PROFILES) {
  test(`${profile}: every indexed check is portable or has exactly one written reason`, () => {
    for (const c of corpus.cases.filter((x) => x.target === profile)) {
      const reasons = reasonFor(c);
      assert.equal(reasons.length, covered.has(key(c.suite, c.scenario)) ? 0 : 1, `${c.suite}: ${c.scenario}`);
    }
  });
}

test('every written reason still names a check', () => {
  for (const reason of NOT_PORTABLE) {
    assert.ok(corpus.cases.some((c) => c.suite === reason.suite && reason.scenario.test(c.scenario)), String(reason.scenario));
    assert.ok(reason.why.length > 20);
  }
});

test('the reference adapter answers exactly the contract, and the README documents it', () => {
  assert.deepEqual([...OPERATIONS].sort(), [...ADAPTER_OPERATIONS].sort());
  const readme = read('conformance/runner/README.md');
  for (const operation of ADAPTER_OPERATIONS) assert.ok(readme.includes(`| \`${operation}`), operation);
});

test('the published coverage table states the current counts', () => {
  const readme = read('conformance/README.md');
  const rows = [...readme.matchAll(/^\| \**([A-Z][a-z -]+?)\** \| \**([\d,]+)\** \| \**([\d,]+)\** \| \**([\d,]+)\** \|$/gm)]
    .map((m) => [m[1].toLowerCase().replaceAll(' ', '-'), ...m.slice(2).map((n) => Number(n.replaceAll(',', '')))]);
  const count = (checks, files) => [checks.length, checks.filter((c) => covered.has(key(c.suite, c.scenario))).length, files.length];
  const expected = [...new Set(corpus.cases.map((c) => c.target))]
    .map((t) => [t, ...count(corpus.cases.filter((c) => c.target === t), cases.filter((c) => c.target === t))]);
  expected.push(['total', ...count(corpus.cases, cases)]);
  assert.deepEqual(rows.sort(), expected.sort());
});

test('every file an assertion names exists', () => {
  for (const c of cases) {
    for (const check of c.expect.checks ?? []) {
      for (const kind of ['json_file', 'text_file', 'base64_file']) {
        const path = check[kind]?.includes('/') ? check[kind] : check[kind] && `${c.fixture_dir}/${check[kind]}`;
        if (path) assert.ok(existsSync(new URL(path, root)), `${c.id}: ${path}`);
      }
    }
  }
});
