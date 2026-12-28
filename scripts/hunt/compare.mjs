// Compare the answers of two hosts for one document and name the disagreement.
//
// Compared: refusal codes, exit status, verdicts and states, check ids, codes,
// paths, computed and stated values, and every diagnostic with its location.
// Not compared: narrative (`message`, `detail`, `remediation`) and the order of
// coded lists.
import { COMMANDS } from './hosts.mjs';

const NARRATIVE = new Set(['message', 'detail', 'remediation']);
// `assess` exits differ by design: only the reference command line maps the report to a status.
const EXIT_COMPARED = new Set(COMMANDS.filter((command) => command !== 'assess'));

const isObject = (value) => value !== null && typeof value === 'object' && !Array.isArray(value);

function strip(value) {
  if (Array.isArray(value)) return value.map(strip);
  if (!isObject(value)) return Object.is(value, -0) ? 0 : value;
  const out = {};
  for (const key of Object.keys(value).sort()) if (!NARRATIVE.has(key) && value[key] !== undefined) out[key] = strip(value[key]);
  return out;
}

/** One host's result for one command, reduced to what both hosts are expected to share. */
export function normalize(command, result) {
  if (!result) return { missing: true };
  if (result.crash !== undefined) return { crash: true, why: result.crash };
  const out = result.out;
  if (result.refused !== undefined) return { refused: result.refused };
  if (isObject(out) && isObject(out.error)) {
    if (result.exit === 2) return { crash: true, why: String(out.error.message ?? '').slice(0, 300) };
    const refusal = { refused: out.error.code ?? null };
    // A calculation refusal names where it stopped; a source refusal carries the code alone.
    if (typeof out.error.code === 'string' && out.error.code.startsWith('CALC-')) {
      if (out.error.cause !== undefined || command === 'verify-cash-flows' && out.error.pointer === 'source') return { refused: 'CALC-CF-SERIES' };
      refusal.pointer = out.error.pointer ?? null;
    }
    return refusal;
  }
  return { ...(EXIT_COMPARED.has(command) ? { exit: result.exit } : {}), out: strip(out) };
}

const canonical = (value) => JSON.stringify(value);
const coded = (list) => list.length > 0 && list.every((item) => isObject(item) && typeof item.code === 'string');

function walk(a, b, path, diffs) {
  if (canonical(a) === canonical(b)) return;
  if (Array.isArray(a) && Array.isArray(b)) {
    if ((coded(a) || a.length === 0) && (coded(b) || b.length === 0)) {
      // A coded list is a multiset: a duplicate matters, the order does not.
      const left = a.map(canonical).sort();
      const remaining = b.map(canonical).sort();
      const onlyA = left.filter((item) => { const at = remaining.indexOf(item); if (at < 0) return true; remaining.splice(at, 1); return false; }).map((item) => JSON.parse(item));
      const onlyB = remaining.map((item) => JSON.parse(item));
      // The same finding at the same place, differing in a member: report the member.
      const place = (item) => canonical([item.code, item.severity, item.section, item.field, item.path, item.period]);
      const loose = (item) => canonical([item.code, item.severity]);
      const unpaired = [];
      for (const item of onlyA) {
        const at = onlyB.findIndex((other) => place(other) === place(item));
        if (at < 0) unpaired.push(item); else walk(item, onlyB.splice(at, 1)[0], `${path}/[${item.code}]`, diffs);
      }
      // Then the same finding at another place: report where each host put it.
      for (const item of unpaired) {
        const at = onlyB.findIndex((other) => loose(other) === loose(item));
        if (at < 0) diffs.push({ path: `${path}/*`, ts: item, py: undefined, code: item.code });
        else walk(item, onlyB.splice(at, 1)[0], `${path}/[${item.code}]`, diffs);
      }
      for (const item of onlyB) diffs.push({ path: `${path}/*`, ts: undefined, py: item, code: item.code });
      return;
    }
    if (a.length !== b.length) diffs.push({ path: `${path}/length`, ts: a.length, py: b.length });
    for (let index = 0; index < Math.min(a.length, b.length); index++) {
      const start = diffs.length;
      walk(a[index], b[index], `${path}/${index}`, diffs);
      if (path === '/out/checks') for (const diff of diffs.slice(start)) {
        const identity = item => ({ check: item?.check ?? null, path: item?.path ?? null });
        diff.subject = { ts: identity(a[index]), py: identity(b[index]) };
      }
    }
    return;
  }
  if (isObject(a) && isObject(b)) {
    for (const key of [...new Set([...Object.keys(a), ...Object.keys(b)])].sort())
      walk(a[key], b[key], `${path}/${key.replace(/~/g, '~0').replace(/\//g, '~1')}`, diffs);
    return;
  }
  diffs.push({ path, ts: a, py: b });
}

// ── Naming a difference ──────────────────────────────────────────────────────
//
// A name must be the same for every document that shows the same disagreement,
// so it keeps codes, states and member names, and drops indexes, section
// names, free text and exact figures.

const shape = (path) => path.replace(/\/\d+(?=\/|$)/g, '/*')
  .replace(/^(\/out\/(?:prose|sections|superseded|extensions))\/[^/]+/, '$1/*')
  .replace(/^(\/out\/(?:sections|superseded|extensions)\/\*)\/.*$/, '$1/…');

function brief(value, path) {
  if (value === undefined) return 'absent';
  if (value === null || typeof value === 'boolean') return String(value);
  if (typeof value === 'number') return /\/(exit|length)$/.test(path) || /\/counts\//.test(path) ? String(value) : 'number';
  if (Array.isArray(value)) return 'list';
  if (typeof value !== 'string') return typeof value;
  if (/^\/out\/(prose|sections|superseded|extensions|custom_)/.test(path)) return 'text';
  if (/\/path$/.test(path)) return /\[[^\]]*\]/.test(value) ? 'path[variant]' : 'path';
  return value.length <= 48 && !/\s/.test(value) ? JSON.stringify(value) : 'text';
}

export function signatureOf(command, diff) {
  if (command === 'assess' && diff.subject && /\/(?:computed|stated)$/.test(diff.path)) {
    const exact = value => value === undefined ? 'absent' : JSON.stringify(value);
    return `${command} ${shape(diff.path)} subject=${JSON.stringify(diff.subject)} ts=${exact(diff.ts)} py=${exact(diff.py)}`;
  }
  const finding = /\/\[([^\]]+)\]\/(.+)$/.exec(diff.path);
  if (finding) {
    // A member one host never states on a finding is one difference, whatever the code.
    if (diff.ts === undefined || diff.py === undefined) return `${command} finding member "${shape(`/${finding[2]}`).slice(1)}" only in ${diff.ts === undefined ? 'py' : 'ts'}`;
    return `${command} finding ${finding[1]} member "${shape(`/${finding[2]}`).slice(1)}" ts=${brief(diff.ts, diff.path)} py=${brief(diff.py, diff.path)}`;
  }
  if (diff.code !== undefined) {
    const item = diff.ts ?? diff.py;
    const extra = item.severity ? `/${item.severity}` : item.state ? `/${item.state}` : item.band ? `/${item.band}` : '';
    return `${command} ${shape(diff.path)} ${diff.code}${extra} only in ${diff.ts ? 'ts' : 'py'}`;
  }
  if (diff.path === '/refused') {
    if ((diff.ts === null) !== (diff.py === null)) return `${command} refuses without a code in ${diff.ts === null ? 'ts' : 'py'}`;
    if (command === 'verify-cash-flows' && diff.ts === 'CALC-CF-SERIES' && !String(diff.py).startsWith('CALC-'))
      return 'verify-cash-flows reports an unreadable source as CALC-CF-SERIES in ts, as the source code in py';
  }
  return `${command} ${shape(diff.path)} ts=${brief(diff.ts, diff.path)} py=${brief(diff.py, diff.path)}`;
}

const crashName = (why) => String(why).replace(/\d+/g, 'N').replace(/'[^']*'|"[^"]*"/g, "'…'").slice(0, 90);
const outcome = (result) => result.crash ? 'crash' : result.refused !== undefined ? `refused ${result.refused ?? '(no code)'}` : 'accepted';

/**
 * Compare `{ts, py}` from `HostPool.verify`. Each entry of `differences` is one
 * named disagreement with the command that shows it. When the hosts disagree on
 * whether the source can be read at all, that is the one difference reported:
 * every command inherits it.
 */
export function compareAnswers(answer, commands = COMMANDS) {
  const differences = [];
  const normal = (host, command) => normalize(command, answer[host][command] ?? answer[host]['*']);
  const seen = new Set();
  const add = (command, signature, diffs) => { if (!seen.has(signature)) { seen.add(signature); differences.push({ command, signature, diffs }); } };
  for (const command of commands) {
    for (const host of ['ts', 'py']) {
      const result = normal(host, command);
      if (result.crash) add(command, `crash in ${host}: ${crashName(result.why)}`, [{ path: '/crash', [host]: 'crash', why: result.why }]);
    }
  }
  if (commands.includes('parse')) {
    const ts = outcome(normal('ts', 'parse'));
    const py = outcome(normal('py', 'parse'));
    if (ts !== py && ts !== 'crash' && py !== 'crash') {
      add('parse', `source: ts ${ts}, py ${py}`, [{ path: '/refused', ts, py }]);
      return { agree: false, differences, signatures: differences.map((difference) => difference.signature) };
    }
  }
  for (const command of commands) {
    const ts = normal('ts', command);
    const py = normal('py', command);
    if (ts.crash || py.crash) continue;
    let diffs = [];
    walk(ts, py, '', diffs);
    // `issues` is partitioned again into errors, warnings and info; one name for all four.
    if (command === 'validate') diffs = diffs.map((diff) => ({ ...diff, path: diff.path.replace(/^\/out\/(errors|warnings|info)\//, '/out/issues/') }));
    // Totals and the overall verdict follow from the entries; name the entries when they differ.
    const consequence = (diff) => /^\/out\/(counts\/|overall_status$|ready$|readiness$|arithmetic$|inventory\/length$|checks\/length$)/.test(diff.path)
      || command === 'validate' && diff.path === '/exit';
    if (diffs.some((diff) => !consequence(diff))) diffs = diffs.filter((diff) => !consequence(diff));
    // A different validity verdict is named with the findings that explain it.
    const validity = diffs.find((diff) => command === 'assess' && diff.path === '/out/valid');
    if (validity) {
      const reasons = diffs.filter((diff) => diff.code !== undefined && /^\/out\/diagnostics\//.test(diff.path));
      const why = [...new Set(reasons.map((diff) => `${diff.code} only in ${diff.ts ? 'ts' : 'py'}`))].sort().slice(0, 3).join(', ');
      add(command, `assess valid ts=${validity.ts} py=${validity.py}${why ? ` (${why})` : ''}`, [validity, ...reasons]);
      continue;
    }
    // One document may show several disagreements in one command; name each, not just the first.
    const names = new Map();
    for (const diff of diffs) {
      const name = signatureOf(command, diff);
      if (!names.has(name)) { if (names.size === 8) break; names.set(name, []); }
      names.get(name).push(diff);
    }
    for (const [name, group] of names) add(command, name, group);
  }
  return { agree: differences.length === 0, differences, signatures: differences.map((difference) => difference.signature) };
}

/** Historical observations marked report-only never suppress a new failure. */
export const knownSignatures = entries => new Set(entries.filter(entry => entry.suppress !== false).map(entry => entry.signature));
