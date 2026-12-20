import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Ajv2020} from 'ajv/dist/2020.js';
import {assessRecord} from '../packages/uwmd-verify/dist/index.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const base = read('conformance/vectors/coverage/office.uwx.md');
const vectors = JSON.parse(read('conformance/vectors/coverage/cases.json'));
const validate = new Ajv2020().compile(JSON.parse(read('spec/diagnostics/assessment.schema.json')));

// Mutate the source, never a rounded JSON projection of it.
export function coverageVectors(record, comparePeer) {
  for (const {id, replace, checks} of vectors) {
    try {
      let source = base;
      for (const [from, to] of replace) {
        assert.equal(source.split(from).length, 2, from);
        source = source.replace(from, () => to);
      }
      const result = assessRecord(source);
      assert(validate(result), JSON.stringify(validate.errors));
      assert.equal(result.valid, true, JSON.stringify(result.diagnostics));
      for (const [path, [state, computed, code]] of Object.entries(checks)) {
        const matches = result.checks.filter(c => c.path === path);
        assert.equal(matches.length, 1, path);
        const [check] = matches;
        assert.equal(check.state, state, JSON.stringify(check));
        if (computed != null) assert.equal(check.computed, computed, path);
        if (code) assert(check.diagnostics.some(d => d.code === code), JSON.stringify(check));
      }
      comparePeer?.(source, result, id);
      record('vectors', id, 'pass');
    } catch (error) {
      record('vectors', id, 'fail', error.message);
    }
  }
}
