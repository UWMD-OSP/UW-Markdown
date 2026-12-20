// Hand-authored statements and expectations; never write the corpus.
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { Ajv2020 } from 'ajv/dist/2020.js';
import { assessRecord, lookupDiagnostic } from '../packages/uwmd-verify/dist/index.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const cases = JSON.parse(read('conformance/vectors/verdicts/cases.json'));
const screen = read('conformance/documents/fixtures/01-minimal-screening.uwx.md');
const ajv = new Ajv2020();
const validate = ajv.compile(JSON.parse(read('spec/diagnostics/assessment.schema.json')));
const dir = mkdtempSync(join(tmpdir(), 'verdicts-'));
const ids = new Set();
function source(v) {
  const base = screen.replace(
    / {2}loan_amount:[\s\S]*?flags: \[\]/,
    [v.quick, v.header, 'flags: []'].filter(Boolean).join('\n'),
  );
  if (v.profile) {
    const address = { section: 'dcf', variant: 'base', pointer: '/a~1b~0c' };
    const row = { address, kind: 'computed' };
    const profile = {
      profile: 'pro-forma',
      level: 'L1',
      convention_registry: 'uwmd.pro-forma.l1.1',
      rows: [row, row],
      relationships: [],
    };
    return base + block('dcf', `"a/b~c":1,"pro_forma":${JSON.stringify(profile)}`, ' variant=base');
  }
  if (!v.service) return base;
  function block(section, data, variant = '') {
    const meta = JSON.parse(screen.split('confidence=medium\n')[1].split('```')[0])._meta;
    meta.section = section;
    return `\n\`\`\`json uw:section=${section}${variant} source=manual ts=2026-01-15T10:00:00Z v=1 confidence=medium\n{"_meta":${JSON.stringify(meta)},${data}}\n\`\`\`\n`;
  }
  return (
    base +
    block('noi_model', '"net_operating_income":135') +
    block('debt_structure', `"annual_debt_service":${v.service}`, ' variant=base')
  );
}
function normalized(result) {
  return JSON.parse(
    JSON.stringify(result, (key, value) => (['message', 'detail'].includes(key) ? undefined : value)),
  );
}
try {
  for (const v of cases) {
    assert(!ids.has(v.id));
    ids.add(v.id);
    const input = source(v);
    const file = join(dir, `${v.id}.uwx.md`);
    writeFileSync(file, input);
    const host = spawnSync(
      process.env.PYTHON || (process.platform === 'win32' ? 'python' : 'python3'),
      ['-B', 'implementations/python/uwmd.py', 'assess', file, JSON.stringify(v.options ?? {})],
      { encoding: 'utf8' },
    );
    assert(host.stdout, host.stderr || String(host.error));
    const result = assessRecord(input, v.options);
    const peer = JSON.parse(host.stdout);
    assert.deepEqual(normalized(peer), normalized(result), v.id);
    assert(validate(result), `${v.id}: ${JSON.stringify(validate.errors)}`);
    for (const [key, value] of Object.entries(v.expect)) assert.equal(result[key], value, `${v.id}: ${key}`);
    const issues = [...result.diagnostics, ...result.checks.flatMap((c) => c.diagnostics)];
    for (const issue of issues) {
      const entry = lookupDiagnostic(issue.code, issue.capability);
      assert(entry && ajv.validate(entry.params_schema, issue.params), `${v.id}: ${JSON.stringify(issue)}`);
    }
    for (const code of v.codes ?? [])
      assert(
        issues.some((d) => d.code === code),
        `${v.id}: ${code}`,
      );
    if (v.profile) {
      assert.equal(result.checks.length, 1);
      assert.equal(result.checks[0].path, '/sections/dcf/content/a~1b~0c');
      assert.equal(result.checks[0].origins.length, 3);
    }
    if (v.computed) assert.equal(String(result.checks[0].computed), v.computed, v.id);
    console.log('PASS', v.id);
  }
  assert(ids.size > 0);
} finally {
  rmSync(dir, { recursive: true, force: true });
}
