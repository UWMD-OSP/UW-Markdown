import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readTrackedTree } from './tracked-tree.mjs';

// Generic tracked-content rules contain no personal patterns.
export const identityRules = [
  ['private-repository', ['underwriter', '-app'].join('')],
  ['private-task', ['TA', 'SK-'].join('') + String.raw`\d`],
  ['private-upstream', ['UP', 'STREAM-'].join('') + String.raw`\d`],
  ['private-corpus', ['Golden', ' Deal'].join('')],
  ['personal-path', String.raw`C:\\+Users`],
  ['session-branch-a', ['co', 'dex/'].join('')],
  ['session-branch-b', ['clau', 'de/'].join('')],
  ['retired-product', ['Banc', 'roft'].join('')],
].map(([id, source]) => ({ id, pattern: new RegExp(source, 'g') }));

export function publicIdentityFindings(path, text, rules = identityRules) {
  const findings = [];
  for (const { id, pattern } of rules) {
    for (const match of text.matchAll(pattern)) {
      findings.push({ path, rule: id, line: text.slice(0, match.index).split('\n').length });
    }
  }
  return findings;
}

export function trackedPublicIdentityFindings(root, files = readTrackedTree(root)) {
  return files.flatMap(({ path, text }) => publicIdentityFindings(path, text));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    if (process.argv.length > 2) throw new Error('This scanner accepts no arguments.');
    const findings = trackedPublicIdentityFindings(process.cwd());
    for (const { path, line, rule } of findings) console.error(`${path}:${line}: public identity policy (${rule})`);
    if (findings.length > 0) process.exitCode = 1;
    else console.log('Generic tracked-content scan passed.');
  } catch (error) {
    console.error(error.message);
    process.exitCode = 1;
  }
}