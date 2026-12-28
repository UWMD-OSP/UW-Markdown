import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { readTrackedTree } from './tracked-tree.mjs';
import { publicVoiceFindings, trackedPublicVoiceFindings, voiceRules } from './public-voice.mjs';
import { trackedPublicIdentityFindings } from './public-identity.mjs';

function withRepository(run) {
  const repo = mkdtempSync(join(tmpdir(), 'uwmd-tree-'));
  try {
    execFileSync('git', ['init', '-q', repo]);
    run(repo);
  } finally {
    assert.equal(dirname(resolve(repo)), resolve(tmpdir()));
    rmSync(repo, { recursive: true, force: true });
  }
}

test('one reading holds every tracked file, with its text, and no untracked file', () => {
  withRepository(repo => {
    writeFileSync(join(repo, 'a λ.md'), 'first\r\n');
    writeFileSync(join(repo, 'b.json'), '{}');
    writeFileSync(join(repo, 'loose.md'), 'untracked');
    execFileSync('git', ['-C', repo, 'add', '--', 'a λ.md', 'b.json']);
    assert.deepEqual(readTrackedTree(repo), [
      { path: 'a λ.md', text: 'first\r\n' }, { path: 'b.json', text: '{}' },
    ]);
  });
});

test('a tracked file that cannot be read is an error, never a silent gap', () => {
  withRepository(repo => {
    writeFileSync(join(repo, 'gone.md'), 'x');
    execFileSync('git', ['-C', repo, 'add', '--', 'gone.md']);
    rmSync(join(repo, 'gone.md'));
    assert.throws(() => readTrackedTree(repo), /gone\.md/);
  });
});

test('both content policies scan the reading they are given, not the disk again', () => {
  const absent = join(tmpdir(), 'uwmd-no-such-directory');
  const files = [
    { path: 'x.md', text: `safe\n${['check', 'point'].join('')}\n` },
    { path: 'y.md', text: `${['Golden', ' Deal'].join('')}\n` },
  ];
  assert.deepEqual(trackedPublicVoiceFindings(absent, files), [{ path: 'x.md', line: 2, rule: 'private-record' }]);
  assert.deepEqual(trackedPublicIdentityFindings(absent, files), [{ path: 'y.md', line: 1, rule: 'private-corpus' }]);
});

// The scan looks at a whole file before it looks line by line. That is only
// sound while a line-level match is always a file-level match too.
test('the whole-file look never hides what the line scan finds, at any line ending or position', () => {
  const lineByLine = (path, text) => text.split('\n').flatMap((raw, index) => {
    const line = raw.replace(/\r$/, '');
    return voiceRules.flatMap(({ id, pattern }) => [...line.matchAll(pattern)].map(() => ({ path, line: index + 1, rule: id })));
  });
  const probes = [
    ['own', 'er ruling'].join(''), ['own', "er's 2026-10-23 ruling"].join(''), ['check', 'points'].join(''),
    ['NO', 'W.md'].join(''), ['paste', 'back'].join('-'), ['launch', 'held'].join(' '), ['As', 'tra'].join(''), ['GP', 'T-4.1'].join(''),
  ];
  let found = 0;
  for (const probe of probes) {
    for (const text of [probe, `${probe}\n`, `${probe}\r\n`, `a\n${probe}`, `a\r\n${probe}\r\nb`, `(${probe})`, `${probe} ${probe}`]) {
      const expected = lineByLine('p.md', text);
      assert.deepEqual(publicVoiceFindings('p.md', text), expected);
      found += expected.length;
    }
  }
  assert.ok(found >= probes.length * 7);
  // A phrase broken over two lines is not a finding, before or after.
  assert.deepEqual(publicVoiceFindings('p.md', `${'own'}er\nruling`), []);
});
