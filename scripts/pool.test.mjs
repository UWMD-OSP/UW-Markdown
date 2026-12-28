import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mapLimit, processLimit, runProcess } from './pool.mjs';

test('results keep the order of the input whatever order the work ends in', async () => {
  const delays = [30, 1, 20, 2, 10];
  const ended = [];
  const got = await mapLimit(delays, 3, async (ms, i) => {
    await new Promise(done => setTimeout(done, ms));
    ended.push(i);
    return i * 10;
  });
  assert.deepEqual(got, [0, 10, 20, 30, 40]);
  assert.notDeepEqual(ended, [0, 1, 2, 3, 4]);
});

test('no more than the limit runs at once, and every item runs once', async () => {
  let active = 0; let peak = 0; const seen = [];
  await mapLimit(Array.from({ length: 20 }, (_, i) => i), 4, async i => {
    active++; peak = Math.max(peak, active); seen.push(i);
    await new Promise(done => setTimeout(done, 1));
    active--;
  });
  assert.equal(peak, 4);
  assert.deepEqual(seen.sort((a, b) => a - b), Array.from({ length: 20 }, (_, i) => i));
});

test('one failure rejects the whole map, never passes as a missing result', async () => {
  await assert.rejects(mapLimit([1, 2, 3], 2, async i => { if (i === 2) throw new Error('two failed'); }), /two failed/);
  await assert.rejects(mapLimit([1], 0, async () => {}), /limit/);
});

test('a child reports status, both streams, a signal and a failed start as spawnSync does', async () => {
  const ok = await runProcess(process.execPath, ['-e', 'console.log("out λ"); console.error("err"); process.exit(3)']);
  assert.deepEqual([ok.status, ok.signal, ok.stdout.trim(), ok.stderr.trim(), ok.error], [3, null, 'out λ', 'err', undefined]);
  const late = await runProcess(process.execPath, ['-e', 'setTimeout(() => {}, 60000)'], { timeout: 200 });
  assert.equal(late.status, null);
  assert.ok(late.error, 'a timeout is an error, not a silent status');
  const absent = await runProcess('uwmd-no-such-program', []);
  assert.ok(absent.error);
  assert.notEqual(absent.status, 0);
});

test('the process limit leaves room for other work on the machine', () => {
  assert.equal(processLimit(1), 1);
  assert.equal(processLimit(4), 2);
  assert.equal(processLimit(64), 4);
});
