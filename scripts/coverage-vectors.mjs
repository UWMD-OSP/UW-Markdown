import assert from 'node:assert/strict';
import {readFileSync} from 'node:fs';
import {Ajv2020} from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import {claimChecks} from '../packages/uwmd-verify/dist/claim-checks.js';
import {assessRecord, parseUWFile, verifyStatedMetrics} from '../packages/uwmd-verify/dist/index.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const base = read('conformance/vectors/coverage/office.uwx.md');
const vectors = JSON.parse(read('conformance/vectors/coverage/cases.json'));
const validate = new Ajv2020().compile(JSON.parse(read('spec/diagnostics/assessment.schema.json')));

const schemas = addFormats(new Ajv2020({strict: false}));
for (const name of ['section-noi-model', 'debt-structure-ltv', 'pro-forma-claim', 'section-debt-structure']) {
  schemas.addSchema(JSON.parse(read(`spec/schemas/${name}.schema.json`)));
}
const validateLoan = schemas.getSchema('https://uwmd.org/schemas/section-debt-structure.schema.json');

// Mutate the source, never a rounded JSON projection of it.
export function coverageVectors(record, comparePeer) {
  for (const {id, replace, checks, invalid, direct, metrics, flag, complete, absent = []} of vectors) {
    try {
      let source = base;
      for (const [from, to] of replace) {
        assert.equal(source.split(from).length, 2, from);
        source = source.replace(from, () => to);
      }
      const result = assessRecord(source);
      comparePeer?.(source, result, id, direct);
      const loans = Object.values(parseUWFile(source).sections.debt_structure ?? {});
      for (const {content: loan} of loans) {
        if (loan?.sizing_metrics?.inplace || loan?.stress_dscr) {
          assert.equal(validateLoan(loan), !invalid, JSON.stringify(validateLoan.errors));
        }
      }
      assert(validate(result), JSON.stringify(validate.errors));
      assert.equal(result.valid, !invalid, JSON.stringify(result.diagnostics));
      if (invalid) assert(result.diagnostics.some(d => d.code === invalid), JSON.stringify(result.diagnostics));
      if (flag) assert(result.flags.some(f => f.code === flag), JSON.stringify(result.flags));
      for (const path of absent) assert(!result.checks.some(c => c.path === path), path);
      if (metrics) {
        const {evidence} = verifyStatedMetrics(parseUWFile(source));
        for (const [path, [state, computed]] of Object.entries(metrics)) {
          const item = evidence.find(c => c.path === path);
          assert.deepEqual([item?.state, item?.computed], [state, computed], JSON.stringify(item));
        }
      }
      // Refused admission reports no check. `direct` cases call the claim engine past it.
      if (invalid) assert.deepEqual(result.checks, []);
      const claims = direct ? claimChecks(parseUWFile(source), []) : result.checks;
      if (complete) assert.deepEqual(claims.map(c => c.path).sort(), Object.keys(checks).sort());
      for (const [path, [state, computed, code]] of Object.entries(checks)) {
        const matches = claims.filter(c => c.path === path);
        assert.equal(matches.length, 1, path);
        const [check] = matches;
        assert.equal(check.state, state, JSON.stringify(check));
        if (computed != null) assert.equal(check.computed, computed, path);
        if (code) assert(check.diagnostics.some(d => d.code === code), JSON.stringify(check));
      }

      record('vectors', id, 'pass');
    } catch (error) {
      record('vectors', id, 'fail', error.message);
    }
  }
}
