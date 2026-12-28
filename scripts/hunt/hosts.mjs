// Worker pools for the two hosts, and the one-process-per-command baseline.
import { spawn, spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

export const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../..');
const PYTHON = process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3');
export const COMMANDS = ['parse', 'assess', 'validate', 'verify-metrics', 'verify-cash-flows', 'verify-capital-stack',
  'verify-lease-up', 'verify-waterfall', 'verify-reserve-accounts', 'verify-reserve-draws'];

const LAUNCH = {
  ts: () => spawn(process.execPath, [join(ROOT, 'scripts/hunt/ts_worker.mjs')], { stdio: ['pipe', 'pipe', 'pipe'] }),
  py: () => spawn(PYTHON, ['-B', join(ROOT, 'scripts/hunt/py_worker.py')],
    { stdio: ['pipe', 'pipe', 'pipe'], env: { ...process.env, PYTHONUTF8: '1' } }),
};

export class Worker {
  constructor(kind, timeoutMs, launch = LAUNCH[kind]) {
    this.kind = kind;
    this.launch = launch;
    this.timeoutMs = timeoutMs;
    this.restarts = 0;
    this.start();
  }
  start() {
    this.child = this.launch();
    const child = this.child;
    this.buffer = '';
    this.stderr = '';
    this.pending = null;
    this.child.stdout.setEncoding('utf8');
    this.child.stdout.on('data', (chunk) => {
      if (child !== this.child) return;
      this.buffer += chunk;
      for (let end = this.buffer.indexOf('\n'); end >= 0; end = this.buffer.indexOf('\n')) {
        const line = this.buffer.slice(0, end);
        this.buffer = this.buffer.slice(end + 1);
        this.settle(JSON.parse(line).results);
      }
    });
    this.child.stderr.setEncoding('utf8');
    this.child.stderr.on('data', (chunk) => { this.stderr = (this.stderr + chunk).slice(-2000); });
    this.child.on('exit', () => {
      if (this.closing || child !== this.child) return;
      const detail = this.stderr.trim().split('\n').pop() ?? '';
      this.settle({ '*': { crash: `host process ended: ${detail.slice(0, 200)}` } });
      this.restarts++;
      this.start();
    });
    this.child.stdin.on('error', () => {});
  }
  settle(results) {
    const pending = this.pending;
    if (!pending) return;
    this.pending = null;
    clearTimeout(pending.timer);
    pending.resolve(results);
  }
  /** One document through every command; a hang or a dead host is a result, not an exception. */
  run(id, bytes, name, commands, fresh) {
    return new Promise((done) => {
      const timer = setTimeout(() => {
        const child = this.child;
        this.settle({ '*': { crash: 'no answer within the time limit' } });
        child.kill();
        this.restarts++;
        this.start();
      }, this.timeoutMs);
      this.pending = { resolve: done, timer };
      this.child.stdin.write(`${JSON.stringify({ id, name, commands, fresh, b64: Buffer.from(bytes).toString('base64') })}\n`);
    });
  }
  close() {
    this.closing = true;
    this.child.stdin.end();
  }
}

/** `size` pairs of hosts; `verify(bytes)` answers `{ts, py}` for one document. */
export class HostPool {
  constructor({ size = 2, timeoutMs = 60000, kinds = ['ts', 'py'] } = {}) {
    this.kinds = kinds;
    this.slots = Array.from({ length: size }, () => Object.fromEntries(kinds.map((kind) => [kind, new Worker(kind, timeoutMs)])));
    this.free = [...this.slots];
    this.waiting = [];
    this.next = 0;
  }
  async verify(bytes, { name = 'document.uwx.md', commands, fresh } = {}) {
    const slot = this.free.pop() ?? await new Promise((ready) => this.waiting.push(ready));
    const id = this.next++;
    try {
      const answers = await Promise.all(this.kinds.map((kind) => slot[kind].run(id, bytes, name, commands, fresh)));
      return Object.fromEntries(this.kinds.map((kind, index) => [kind, answers[index]]));
    } finally {
      const waiter = this.waiting.shift();
      if (waiter) waiter(slot); else this.free.push(slot);
    }
  }
  get restarts() {
    return this.slots.reduce((sum, slot) => sum + this.kinds.reduce((n, kind) => n + slot[kind].restarts, 0), 0);
  }
  close() {
    for (const slot of this.slots) for (const kind of this.kinds) slot[kind].close();
  }
}

/** The present way: one process per command per host. Returns the same `{ts, py}` shape. */
export function verifyThroughCommandLine(bytes, commands = COMMANDS) {
  const directory = mkdtempSync(join(tmpdir(), 'uwmd-hunt-cli-'));
  const file = join(directory, 'document.uwx.md');
  writeFileSync(file, bytes);
  const answer = { ts: {}, py: {} };
  try {
    for (const command of commands) {
      const flags = command === 'parse' || command === 'assess' ? [] : ['--json'];
      const ts = spawnSync(process.execPath, [join(ROOT, 'packages/uwmd-cli/bin/uwmd.mjs'), command, file,
        ...(command === 'parse' ? ['--compact'] : command === 'assess' ? ['--json'] : flags)],
      { encoding: 'utf8', maxBuffer: 1 << 28 });
      const py = spawnSync(PYTHON, ['-B', join(ROOT, 'implementations/python/uwmd.py'), command, file, ...flags],
        { encoding: 'utf8', maxBuffer: 1 << 28, env: { ...process.env, PYTHONUTF8: '1' } });
      for (const [kind, child] of [['ts', ts], ['py', py]]) {
        let out;
        try { out = JSON.parse(child.stdout); } catch { out = undefined; }
        answer[kind][command] = out === undefined
          ? { exit: child.status, refused: /\[([A-Z][A-Z0-9_-]+)\]/.exec(child.stderr ?? '')?.[1] ?? null }
          : { exit: child.status, out };
      }
    }
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
  return answer;
}
