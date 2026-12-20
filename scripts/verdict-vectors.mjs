import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { ordered } from '../packages/uwmd-verify/dist/assessment.js';
import { assessRecord, lookupDiagnostic } from '../packages/uwmd-verify/dist/index.js';

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const json = path => JSON.parse(read(path));
const ajv = new Ajv2020();
const valid = ajv.compile(json('spec/diagnostics/assessment.schema.json'));
const vectorSchema = ajv.compile(json('conformance/vectors/verdicts/schema.json'));
const cases = json('conformance/vectors/verdicts/cases.json');
assert(vectorSchema(cases), JSON.stringify(vectorSchema.errors));
const ids = cases.map(v => v.id);
assert.equal(new Set(ids).size, cases.length);
const indexed = json('conformance/corpus-index.json').cases.filter(c => c.suite === 'vectors' && c.scenario.startsWith('verdict-'));
assert.deepEqual(indexed.map(c => c.scenario).sort(), ids.sort());

export function verdictVectors(record, comparePeer) {
  for (const {id, inputs, expected} of cases) {
    try {
      const result = assessRecord(read(inputs.fixture), inputs.options);
      const report = json(expected.report);
      assert(valid(result), JSON.stringify(valid.errors));
      const {valid: admitted, ready, arithmetic, checks} = result;
      assert.equal(arithmetic ?? (admitted === null ? 'unsupported' : 'invalid'), expected.state);
      assert.deepEqual({valid: admitted, ready, arithmetic}, {valid: report.valid, ready: report.ready, arithmetic: report.arithmetic});
      const issues = [...result.diagnostics, ...checks.flatMap(c => c.diagnostics)];
      assert.deepEqual(issues.map(d => d.code), expected.codes);
      assert.deepEqual(issues.map(({code, path, params, action, period}) =>
        ({code, path, params, action, ...(period !== undefined && {period})})), report.diagnostics);
      for (const issue of issues) {
        const entry = lookupDiagnostic(issue.code, issue.capability);
        assert(entry && ajv.validate(entry.params_schema, issue.params), JSON.stringify(issue));
      }
      if (report.origins) {
        assert.equal(checks.length, 1);
        assert.equal(checks[0].origins.length, report.origins);
        assert.equal(checks[0].path, report.diagnostics[0].path);
        assert.equal(checks[0].period, report.diagnostics[0].period);
      }
      if (report.computed) assert.equal(String(checks[0].computed), report.computed);
      if (report.absent) assert.deepEqual(result.inventory.find(i => i.path === report.absent),
        {path:report.absent, state:'not_present', stated:false});
      for (const path of report.summaries ?? []) assert.deepEqual(result.inventory.find(i => i.path === path),
        {path, state:'present', stated:true, assessment:'not_checkable', reason:'no_applicable_formula'});
      if (id === 'verdict-multi-period') {
        assert.deepEqual(ordered([...issues].reverse().concat(issues)), issues);
      }
      if (inputs.received) {
        const wire = {...result, diagnostics:[inputs.received, ...result.diagnostics]};
        assert(valid(wire), JSON.stringify(valid.errors));
        const [opaque] = ordered(JSON.parse(JSON.stringify(wire)).diagnostics);
        assert.deepEqual(opaque, inputs.received);
        assert.equal(lookupDiagnostic(opaque.code, opaque.capability), undefined);
      }
      comparePeer?.(inputs, result, id);
      record('vectors', id, 'pass');
    } catch (error) {
      record('vectors', id, 'fail', error.message);
    }
  }
}
