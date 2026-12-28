// One reading of the tracked tree, shared by every guard that scans all of it.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

/** Every tracked path with its current text. An unreadable tracked file throws. */
export function readTrackedTree(root) {
  return execFileSync('git', ['-c', 'core.fsmonitor=false', 'ls-files', '-z'], {
    cwd: root, encoding: 'utf8', maxBuffer: 1 << 28,
  }).split('\0').filter(Boolean).map(path => ({ path, text: readFileSync(resolve(root, path), 'utf8') }));
}
