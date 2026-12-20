import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { verdictVectors } from './verdict-vectors.mjs';

function normalized(result) {
  return JSON.parse(JSON.stringify(result, (key, value) => ['message', 'detail'].includes(key) ? undefined : value));
}
verdictVectors((_suite, id, status, detail) => {
  console.log(status.toUpperCase(), id, detail ?? '');
  if (status !== 'pass') process.exitCode = 1;
}, ({fixture, options}, result, id) => {
  const host = spawnSync(process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
    ['-B', 'implementations/python/uwmd.py', 'assess', fixture, JSON.stringify(options ?? {})], {encoding:'utf8'});
  assert.equal(host.status, 0, host.stderr || String(host.error));
  assert.deepEqual(normalized(JSON.parse(host.stdout)), normalized(result), id);
});
