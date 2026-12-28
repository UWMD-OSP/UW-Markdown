import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import test from 'node:test';
const directory = new URL('../docs/rfcs/', import.meta.url);
const drafts = readdirSync(directory).filter(name => /^01(?:3[9]|4\d|5[01])-/.test(name));
for (const name of drafts) test(`${name}: draft status, scope and decision boundary`, () => {
  const text = readFileSync(new URL(name, directory), 'utf8');
  assert.match(text, /^status: draft$/m);
  assert.doesNotMatch(text, /throwaway|prototype|working branch|not yet\s+part of the repository/i);
  assert.doesNotMatch(text, /implementation[^.]*was\s+written|It follows an independent/i);
  if (Number(name.slice(0, 4)) < 150) {
    assert.equal((text.match(/^## Open before acceptance$/gm) ?? []).length, 1);
    assert.match(text, /## Open before acceptance\n\n- /);
  }
  assert.doesNotMatch(text, /Settled by a practice\s+review|\*\*Reference choice:\*\* accepted/i);
});
test('fixture 07 has one draft owner', () => {
  const read = number => readFileSync(new URL(drafts.find(name => name.startsWith(number)), directory), 'utf8');
  assert.match(read('0147'), /owns[^\n]*fixture 07/i);
  assert.match(read('0149'), /fixture 07[^\n]*defers to RFC 0147/i);
  assert.doesNotMatch(read('0149'), /expected\.json` is not edited/);
  assert.doesNotMatch(read('0149'), /Fixture 07.s manifest is respelled; its expectation is untouched/);
  assert.doesNotMatch(read('0149'), /links (?:are )?unchanged/);
});
test('profile drafts describe available checks without claiming missing modules', () => {
  const read = number => readFileSync(new URL(drafts.find(name => name.startsWith(number)), directory), 'utf8');
  assert.doesNotMatch(read('0146'), /portable runner has no case/);
  assert.doesNotMatch(read('0147'), /checked-in Python has no portfolio/);
  assert.doesNotMatch(read('0148'), /verify-pro-forma` is unsupported|implement a new checked-in profile-verifier/);
  assert.match(read('0149'), /#551.*#552/);
});
