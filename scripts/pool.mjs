// Bounded concurrency for checks whose cost is starting processes.
import { spawn } from 'node:child_process';
import { availableParallelism } from 'node:os';

/** At most half the machine and never more than four, so other work keeps room. */
export const processLimit = (cpus = availableParallelism()) => Math.min(4, Math.max(1, Math.floor(cpus / 2)));

/** `Promise.all(items.map(fn))` with at most `limit` running; results keep input order. */
export async function mapLimit(items, limit, fn) {
  if (!(limit >= 1)) throw new RangeError(`Invalid concurrency limit: ${limit}`);
  const results = new Array(items.length);
  let next = 0;
  const lane = async () => {
    while (next < items.length) {
      const i = next++;
      results[i] = await fn(items[i], i);
    }
  };
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, lane));
  return results;
}

/** An asynchronous `spawnSync(..., { encoding: 'utf8' })`: always resolves, never hides a failed start. */
export function runProcess(command, args, { timeout, ...options } = {}) {
  return new Promise(done => {
    const child = spawn(command, args, { windowsHide: true, ...options, stdio: ['ignore', 'pipe', 'pipe'] });
    const out = []; const err = [];
    let error;
    const timer = timeout && setTimeout(() => { error = new Error(`Timed out after ${timeout} ms`); child.kill(); }, timeout);
    child.stdout.on('data', chunk => out.push(chunk));
    child.stderr.on('data', chunk => err.push(chunk));
    child.on('error', cause => { error ??= cause; finish(null, null); });
    child.on('close', (status, signal) => finish(status, signal));
    const finish = (status, signal) => {
      clearTimeout(timer);
      done({
        status: error ? null : status, signal, ...(error ? { error } : {}),
        stdout: Buffer.concat(out).toString('utf8'), stderr: Buffer.concat(err).toString('utf8'),
      });
    };
  });
}
