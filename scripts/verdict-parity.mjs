import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { claimChecks } from '../packages/uwmd-verify/dist/claim-checks.js';
import { parseUWFile, verifyStatedMetrics } from '../packages/uwmd-verify/dist/index.js';
import { coverageVectors } from './coverage-vectors.mjs';
import { verdictVectors } from './verdict-vectors.mjs';

function normalized(result) {
  return JSON.parse(JSON.stringify(result, (key, value) => ['message', 'detail'].includes(key) ? undefined : value));
}
// Compare multisets, not maps: a duplicate check is as significant as an omission.
function checks(items) {
  return items.map(c => [c.path, c.check, c.state, c.diagnostics.map(d => d.code).sort()]).sort();
}
// A direct claim list has no assessment order. Compare whole claims: figures and
// every diagnostic with its path and parameters, not only states and codes.
function directClaims(items) {
  return items.map(c => [c.path, c.check, c.state, c.stated ?? null, c.computed ?? null, c.period ?? null, c.origins ?? null,
    c.diagnostics.map(d => JSON.stringify([d.code, d.path, Object.entries(d.params).sort()])).sort()])
    .sort((a, b) => JSON.stringify(a) < JSON.stringify(b) ? -1 : 1);
}
function reasons(items) {
  return items.map(c => [c.path, c.state, c.reason ?? null]).sort();
}
coverageVectors((_suite, id, status, detail) => {
  console.log(status.toUpperCase(), id, detail ?? '');
  if (status !== 'pass') process.exitCode = 1;
}, (source, result, id, direct) => {
  const host = spawnSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
    ['-B', '-c', `
import sys, json
from uwmd_reader import parse
from uwmd_assessment import assess_record, diagnostic
from uwmd_claims import claim_checks
from uwmd_metrics import verify_stated_metrics
doc = parse(sys.stdin.buffer.read())
result = assess_record(doc)
claims = claim_checks(doc, [], diagnostic) if sys.argv[1] == 'direct' else result['checks']
print(json.dumps(dict(result=result, claims=claims, metrics=verify_stated_metrics(doc)['evidence'])))
`, direct ? 'direct' : 'assess'],
    {cwd:'implementations/python', encoding:'utf8', input:source});
  assert.equal(host.status, 0, host.stderr || String(host.error));
  const peer = JSON.parse(host.stdout);
  const parsed = parseUWFile(source);
  const claims = direct ? claimChecks(parsed, []) : result.checks;
  assert.deepEqual(checks(peer.claims), checks(claims));
  if (direct) assert.deepEqual(directClaims(peer.claims), directClaims(claims), id);
  assert.deepEqual(reasons(peer.metrics), reasons(verifyStatedMetrics(parsed).evidence));
  assert.deepEqual(normalized(peer.result), normalized(result), id);
});
verdictVectors((_suite, id, status, detail) => {
  console.log(status.toUpperCase(), id, detail ?? '');
  if (status !== 'pass') process.exitCode = 1;
}, ({fixture, options}, result, id) => {
  const host = spawnSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
    ['-B', 'implementations/python/uwmd.py', 'assess', fixture, JSON.stringify(options ?? {})], {encoding:'utf8'});
  assert.equal(host.status, 0, host.stderr || String(host.error));
  assert.deepEqual(normalized(JSON.parse(host.stdout)), normalized(result), id);
});
