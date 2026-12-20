import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { coverageVectors } from './coverage-vectors.mjs';
import { verdictVectors } from './verdict-vectors.mjs';

function normalized(result) {
  return JSON.parse(JSON.stringify(result, (key, value) => ['message', 'detail'].includes(key) ? undefined : value));
}
coverageVectors((_suite, id, status, detail) => {
  console.log(status.toUpperCase(), id, detail ?? '');
  if (status !== 'pass') process.exitCode = 1;
}, (source, result, id) => {
  const host = spawnSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
    ['-B', '-c', 'import sys,json; from uwmd_reader import parse; from uwmd_assessment import assess_record; print(json.dumps(assess_record(parse(sys.stdin.buffer.read()))))'],
    {cwd:'implementations/python', encoding:'utf8', input:source});
  assert.equal(host.status, 0, host.stderr || String(host.error));
  assert.deepEqual(normalized(JSON.parse(host.stdout)), normalized(result), id);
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
