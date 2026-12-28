// Portable cases for the optional profiles, called by gen-conformance-cases.mjs.
//
// Each function restates every reference check of one profile: the same fixture,
// the same frozen expectation, one row per assertion the reference runner makes.
// A check that cannot be restated whole is listed in NOT_PORTABLE with its
// reason; it is never restated in part. An expectation written here as a literal
// is one the reference runner itself holds as a literal.

import { createHash } from 'node:crypto';
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { join, resolve, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import Ajv2020 from 'ajv/dist/2020.js';
// Only to write inputs the reference runner builds in memory, never an expectation.
import { DOCUMENT_FACT_DEFINITIONS, buildMeta, canonicalizeUWEnvelope, parseUWFile, toUWEnvelope } from '../packages/uwmd-verify/dist/index.js';

const ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const CONFORMANCE = join(ROOT, 'conformance');
const read = (path) => readFileSync(path, 'utf8');
const json = (path) => JSON.parse(read(path));
const rel = (path) => path.slice(ROOT.length + 1).replaceAll('\\', '/');
const dirs = (base) => readdirSync(base).filter((name) => statSync(join(base, name)).isDirectory()).sort();
const token = (key) => String(key).replaceAll('~', '~0').replaceAll('/', '~1');

/** An `assertions` expectation over an optional frozen baseline file. */
const asserts = (file, checks, extra = {}) => ({ kind: 'assertions', ...(file ? { file } : {}), ...extra, checks });
const same = (path, baseline = path) => ({ path, op: 'equals', baseline });
const literal = (path, value) => ({ path, op: 'equals', value });
const codes = (path, op, source) => ({ path, pluck: 'code', op, ...source });

/** Checks that stay with the reference runner, and why. */
export const NOT_PORTABLE = [
  { suite: 'packages', scenario: /^accept\/.* \[schema\]$/,
    why: 'Holds a corpus file against a JSON Schema. The driver has no schema validator (standard library only), and no implementation is asked anything; what one must answer is the case without [schema].' },
  { suite: 'extension-envelope', scenario: /^(native-complete-carriers|authentication-and-admission|retained-review-controls|production-consumer-routes)$/,
    why: 'Runs whole test programs written against the reference library\'s own functions. There is no fixture with a frozen answer to restate.' },
  { suite: 'modules', scenario: / \[schema-parity\]$/,
    why: 'Compares the loader\'s verdict with a JSON Schema validator\'s. The driver has no schema validator (standard library only); the loader\'s own verdict is the case without [schema-parity].' },
  { suite: 'modules', scenario: /^asset-classes\/same-document-across-hosts$/,
    why: 'Compares three corpus files with each other. No implementation is asked anything.' },
];

const PROFILE_CASES = {
  // RFC 0092. The exit code is the report's own when frozen; otherwise it follows
  // from the frozen counts: a failed or unverifiable assertion exits 1.
  'pro-forma': ({ add }) => {
    for (const id of dirs(join(CONFORMANCE, 'pro-forma'))) {
      const dir = join(CONFORMANCE, 'pro-forma', id);
      const expected = json(join(dir, 'expected.json'));
      const { failed, unverifiable } = expected.coverage.by_verdict;
      add('pro-forma', id, 'verify-pro-forma', 'verify-pro-forma', ['deal.uwx.md', '--json'], dir, {
        kind: 'json-subset', file: 'expected.json', exit_code: expected.exit_code ?? (failed + unverifiable > 0 ? 1 : 0),
      }, ['parse', 'pro-forma-verify']);
    }
  },

  // RFC 0015 relationship profiles, and the composite graphs and rollups of RFC 0021.
  portfolio: ({ add }) => {
    const base = join(CONFORMANCE, 'portfolio-relationships');
    for (const id of dirs(base)) {
      const dir = join(base, id);
      const expected = json(join(dir, 'expected.json'));
      const file = rel(join(dir, 'expected.json'));
      if (existsSync(join(dir, 'package-manifest.json'))) {
        add('portfolio-relationships', id, 'project-package-edges', 'project-package-edges', ['package-manifest.json'], dir, asserts(file, [
          { path: '/errors', op: 'empty', baseline: '/ok' },
          { path: '/edges', pluck: 'id', op: 'equals', baseline: '/projected_edge_ids' },
          { path: '/edges', pluck: 'type', op: 'equals', baseline: '/projected_types' },
        ]), ['portfolio-relationships']);
        continue;
      }
      const touching = expected.edges_touching;
      add('portfolio-relationships', id, 'validate-portfolio', 'validate-portfolio', ['profile.json', ...(touching ? [touching.entity] : [])], dir, asserts(file, [
        { path: '/errors', op: 'empty', baseline: '/ok' },
        ...(expected.expected_codes ? [codes('/errors', 'includes', { baseline: '/expected_codes' })] : []),
        ...(expected.uninterpreted ? [same('/uninterpreted')] : []),
        // `entities[5].x_vintage` in the baseline is the pointer /entities/5/x_vintage.
        ...(expected.preserved_paths ?? []).map((path) => ({ path: `/profile/${path.replace(/\[(\d+)\]/g, '.$1').split('.').map(token).join('/')}`, op: 'present' })),
        ...(touching ? [{ path: '/touching', op: 'count', baseline: '/edges_touching/count' }] : []),
        ...(expected.edge_count !== undefined ? [{ path: '/edges', op: 'count', baseline: '/edge_count' }] : []),
      ]), ['portfolio-relationships']);
    }
    for (const id of dirs(join(CONFORMANCE, 'composition', 'composite'))) {
      const dir = join(CONFORMANCE, 'composition', 'composite', id);
      const expected = json(join(dir, 'expected.json'));
      add('composition', `composite/${id}`, 'resolve-composite', 'resolve-composite', ['case.json'], dir, asserts('expected.json', [
        same('/status'),
        ...(expected.expected_code ? [codes('/issues', 'includes', { value: [expected.expected_code] })] : []),
        ...(expected.depth !== undefined ? [same('/depth')] : []),
        ...(expected.member_count !== undefined ? [same('/member_count')] : []),
        ...(expected.order_leaves_first ? [{ path: '/order', op: 'children-first', json_file: 'case.json', pointer: '/links' }] : []),
        ...(expected.stale ? [
          { path: '/stale', op: 'count', value: expected.stale.length },
          ...['parent', 'child'].map((member) => ({ path: '/stale', pluck: member, op: 'members-equal', value: expected.stale.map((s) => s[member]) })),
        ] : []),
      ]));
      // Parents and children are compared as two lists, which is exact only for one pair.
      if ((expected.stale ?? []).length > 1) throw new Error(`composite/${id}: compare stale pairs, not lists`);
    }
    for (const id of dirs(join(CONFORMANCE, 'composition', 'rollup'))) {
      const dir = join(CONFORMANCE, 'composition', 'rollup', id);
      const expected = json(join(dir, 'expected.json'));
      const stated = json(join(dir, 'case.json')).aggregates;
      add('composition', `rollup/${id}`, 'verify-rollup', 'verify-rollup', ['case.json'], dir, asserts('expected.json', [
        same('/verdict'),
        ...(expected.expected_code ? [codes('/issues', 'includes', { value: [expected.expected_code] })] : []),
        ...(expected.decided_before_arithmetic ? [{ path: '/aggregates', pluck: 'recomputed', op: 'subset-of', value: [null] }] : []),
      ]));
      if (stated.length === 0) throw new Error(`rollup/${id}: states no aggregate`);
    }
  },

  // RFC 0007. The frozen grid holds null for a failed cell.
  sensitivity: ({ add }) => {
    for (const id of dirs(join(CONFORMANCE, 'sensitivity'))) {
      const dir = join(CONFORMANCE, 'sensitivity', id);
      const expected = json(join(dir, 'expected.json'));
      const unchanged = Object.keys(expected.assert_unchanged ?? {});
      add('sensitivity', id, 'evaluate-sensitivity', 'evaluate-sensitivity', ['deal.uwx.md', 'sensitivity.json', ...unchanged], dir, asserts('expected.json', [
        same('/ok'),
        ...(!expected.ok ? [same('/error/code', '/expected_code')] : [
          same('/failed_cells'),
          ...(expected.round_to !== undefined ? [same('/round_to')] : []),
          { path: '/grid', op: 'count', value: expected.grid.length },
          ...expected.grid.flatMap((row, r) => [
            { path: `/grid/${r}`, op: 'count', value: row.length },
            ...row.flatMap((value, c) => (value === null ? [literal(`/grid/${r}/${c}/ok`, false)]
              : [literal(`/grid/${r}/${c}/ok`, true), same(`/grid/${r}/${c}/value`, `/grid/${r}/${c}`)])),
          ]),
          ...(expected.expected_cell_errors ?? []).flatMap(({ row, col }, i) => [
            literal(`/grid/${row}/${col}/ok`, false), same(`/grid/${row}/${col}/error/code`, `/expected_cell_errors/${i}/code`)]),
          ...unchanged.map((path) => same(`/after/${token(path)}`, `/assert_unchanged/${token(path)}`)),
        ]),
      ]), ['calc-sensitivity']);
    }
  },

  // RFC 0005. Each fixture says whether its summary is exact or held to a tolerance.
  stochastic: ({ add }) => {
    const inputs = (at = '') => [`${at}deal.uwx.md`, `${at}stochastic.json`];
    for (const id of dirs(join(CONFORMANCE, 'stochastic'))) {
      const dir = join(CONFORMANCE, 'stochastic', id);
      const expected = json(join(dir, 'expected.json'));
      if (expected.ok && !expected.summary) throw new Error(`stochastic/${id}: no frozen summary`);
      add('stochastic', id, 'evaluate-stochastic', 'evaluate-stochastic', inputs(), dir, asserts('expected.json', [
        same('/ok'),
        ...(!expected.ok ? [same('/error/code', '/expected_code')] : [
          ...(expected.assert_reproducible ? [{ path: '/repeat/summary', op: 'equals', response: '/summary' }] : []),
          ...(expected.expected_sampled ? [same('/sampled', '/expected_sampled')] : []),
          ...Object.keys(expected.assert_within ?? {}).map((stat) => ({ path: `/summary/${stat}`, op: 'within', baseline: `/assert_within/${stat}` })),
          expected.exactness === 'exact' ? same('/summary')
            : { path: '/summary', op: 'close', baseline: '/summary', tolerance: expected.relative_tolerance ?? 1e-9 },
        ]),
      ]), ['calc-stochastic']);
      if (expected.differs_from) {
        add('stochastic', `${id} [differs from ${expected.differs_from}]`, 'evaluate-stochastic', 'evaluate-stochastic', inputs(), dir, asserts(null, [
          { path: '/summary', op: 'differs', companion: '/summary' },
        ], { companion: { command: 'evaluate-stochastic', args: inputs(`../${expected.differs_from}/`) } }), ['calc-stochastic']);
      }
    }
  },

  // RFC 0129 document facts. The reference runner builds these inputs in memory;
  // here each one is a file under derived/document-facts/.
  'document-facts': ({ add, derive }) => {
    const SUITE = 'document-facts';
    const source = join(CONFORMANCE, SUITE);
    const cases = json(join(source, 'cases.json'));
    const pretty = (value) => `${JSON.stringify(value, null, 2)}\n`;
    const FENCE = '```';
    const meta = (section) => buildMeta(section, 1, { source: 'manual', actor: 'uwmd-fixture', timestamp: '2026-10-01T00:00:00Z' });
    const block = (section, payload, variant) => `\n${FENCE}json uw:section=${section}${variant ? ` variant=${variant}` : ''}\n${JSON.stringify({ _meta: meta(section), ...payload })}\n${FENCE}\n`;
    const deal = (id, blocks) => `---\nuw_version: "3.0"\ndeal_id: ${id}\ncurrency_code: USD\n---\n${blocks.join('')}`;
    const run = (check, operation, command, args, dir, checks, file) => add(SUITE, check, operation, command, args, dir, asserts(file, checks));
    const unchanged = (file) => ({ path: '/request', op: 'equals', json_file: file });
    const targetUnchanged = { path: '/target_after', op: 'equals', response: '/target_before' };
    const noEdits = { path: '/edits', op: 'empty', value: true };
    const inventory = (doc) => ({ source_ids: doc.governing_documents, conflicting_source_ids: [] });

    cases.forEach((c, i) => {
      if (c.operation === 'control') return;
      const file = 'conformance/document-facts/cases.json';
      const at = (path) => `/${i}${path}`;
      const request = { profile: c.profile, ...(c.document ? { document: c.document } : {}), source_inventory: c.source_inventory };
      const dir = derive(SUITE, c.id, 'request.json', pretty(request));
      if (c.operation === 'validate') {
        run(c.id, 'validate-document-facts', 'validate-document-facts', ['request.json'], dir,
          [codes('/errors', 'equals', { baseline: at('/expected_codes') }), unchanged('request.json')], file);
        if (c.expected_codes.length > 0) return;
        const facts = Object.keys(c.document.facts);
        const stated = facts.filter((fact) => c.document.facts[fact].value !== null).sort();
        const id = 'qa-conformance-fact-target';
        const destinations = facts.map((fact) => ({ fact, deal_id: id, section: fact.split('.')[0], variant: fact.startsWith('debt_structure.') ? 'senior' : null, currency_code: 'USD' }));
        const selection = { source_inventory: c.source_inventory, destinations };
        derive(SUITE, c.id, 'target.uwx.md', deal(id, [block('property'), block('valuation'), block('debt_structure', {}, 'senior')]));
        derive(SUITE, c.id, 'projection.json', pretty({ ...request, selection }));
        derive(SUITE, c.id, 'projection-other-currency.json', pretty({ ...request, selection: { ...selection, destinations: destinations.map((d) => ({ ...d, currency_code: 'EUR' })) } }));
        run(c.id, 'project-document-facts', 'project-document-facts', ['projection.json', 'target.uwx.md'], dir, [
          { path: '/edits', pluck: 'fact', op: 'equals', value: stated },
          ...stated.flatMap((fact, n) => ['value', 'source_ref'].map((member) => ({
            path: `/edits/${n}/${member}`, op: 'equals', json_file: 'projection.json', pointer: `/document/facts/${token(fact)}/${member}` }))),
          { path: '/edits', pluck: 'field', op: 'excludes', value: ['purchase_price', 'underwritten_value', 'ltv', 'net_operating_income'] },
          unchanged('projection.json'), targetUnchanged,
        ]);
        run(c.id, 'project-other-currency', 'project-document-facts', ['projection-other-currency.json', 'target.uwx.md'], dir,
          [noEdits, unchanged('projection-other-currency.json')]);
      } else if (c.operation === 'raw') {
        run(c.id, 'parse-document-facts', 'parse-document-facts', ['request.json', `../../../../document-facts/${c.file}`], dir,
          [same('/error/code', at('/expected_code')), unchanged('request.json')], file);
      } else if (c.operation === 'view') {
        derive(SUITE, c.id, 'document.json.txt', JSON.stringify(c.document, null, 2));
        run(c.id, 'render-document-facts', 'render-document-facts', ['request.json'], dir, [
          { path: '/content', op: 'contains-text', text_file: 'document.json.txt' },
          literal('/compile/ok', false),
          codes('/compile/issues', 'includes', { value: ['LITE_COMPILE_DOCUMENT_PROFILE_UNSUPPORTED'] }),
          unchanged('request.json'),
        ]);
      } else throw new Error(`document-facts/${c.id}: unknown operation ${c.operation}`);
    });

    // The named controls (conformance/document-facts/controls.mjs), one case per step.
    const quote = () => json(join(source, 'loan-quote.json'));
    const frozenQuote = { op: 'equals', json_file: 'conformance/document-facts/loan-quote.json' };
    const selection = (doc) => ({ source_inventory: inventory(doc), destinations: [{ fact: 'debt_structure.loan_amount', deal_id: 'qa-target', section: 'debt_structure', variant: 'senior', currency_code: 'USD' }] });
    const senior = (extra) => deal('qa-target', [block('debt_structure', { _role: 'senior', ...extra }, 'senior')]);
    const controls = {
      'projection-noop-conflict-exact-variant': (id) => {
        const document = quote();
        document.facts = { 'debt_structure.loan_amount': document.facts['debt_structure.loan_amount'] };
        const other = selection(document);
        other.destinations[0].variant = 'junior';
        const dir = derive(SUITE, id, 'projection.json', pretty({ profile: 'loan-quote-v1', document, selection: selection(document) }));
        derive(SUITE, id, 'projection-other-variant.json', pretty({ profile: 'loan-quote-v1', document, selection: other }));
        derive(SUITE, id, 'target.uwx.md', senior());
        derive(SUITE, id, 'target-same-amount.uwx.md', senior({ loan_amount: 1000000 }));
        derive(SUITE, id, 'target-other-amount.uwx.md', senior({ loan_amount: 2 }));
        const step = (operation, projection, target, check) => run(id, operation, 'project-document-facts', [projection, target], dir, [check, unchanged(projection), targetUnchanged]);
        step('project-document-facts', 'projection.json', 'target.uwx.md', { path: '/edits', op: 'count', value: 1 });
        step('project-other-variant', 'projection-other-variant.json', 'target.uwx.md', noEdits);
        step('project-same-amount', 'projection.json', 'target-same-amount.uwx.md', { path: '/report/noops', op: 'count', value: 1 });
        step('project-other-amount', 'projection.json', 'target-other-amount.uwx.md', { path: '/report/conflicts', op: 'count', value: 1 });
      },
      'amendments-and-governing-conflicts': (id) => {
        const document = { ...quote(), artifact_kind: 'amendment', supersedes: 'qa-prior' };
        const conflicting = { ...document, artifact_kind: 'quote' };
        const dir = derive(SUITE, id, 'amendment.json', pretty({ profile: 'loan-quote-v1', document, selection: selection(document) }));
        derive(SUITE, id, 'conflicting-sources.json', pretty({ profile: 'loan-quote-v1', document: conflicting, selection: {
          ...selection(conflicting), source_inventory: { ...inventory(conflicting), conflicting_source_ids: conflicting.governing_documents } } }));
        derive(SUITE, id, 'target.uwx.md', senior());
        run(id, 'project-amendment', 'project-document-facts', ['amendment.json', 'target.uwx.md'], dir, [noEdits]);
        run(id, 'project-conflicting-sources', 'project-document-facts', ['conflicting-sources.json', 'target.uwx.md'], dir, [noEdits]);
      },
      'closed-allowlists-and-native-types': (id) => {
        // The lists the control itself holds as literals.
        const allowed = {
          'loan-quote-v1': 'loan_amount loan_purpose loan_type rate_type interest_rate rate_index rate_spread_bps rate_floor_pct amortization_years loan_term_years io_period_months recourse prepayment_type origination_fee_pct exit_fee_pct lender_type'.split(' ').map((k) => `debt_structure.${k}`),
          'offering-memorandum-v1': ['property.year_built', 'property.total_units', 'property.total_nra_sqft', 'valuation.appraised_value', 'valuation.appraised_as_of', 'valuation.appraisal_report_date'],
          'appraisal-abstract-v1': ['valuation.appraised_value', 'valuation.appraised_as_of', 'valuation.appraisal_report_date', 'valuation.appraisal_approach', 'valuation.appraisal_cap_rate'],
        };
        for (const [profile, facts] of Object.entries(allowed)) {
          const document = json(join(source, `${profile.replace(/-v1$/, '')}.json`));
          for (const fact of facts) {
            const { kind } = DOCUMENT_FACT_DEFINITIONS[profile][fact];
            const value = kind === 'number' ? 0 : kind === 'date' ? '2024-02-29' : kind[0];
            const name = `${profile}.${fact}`;
            const dir = derive(SUITE, id, `${name}.json`, pretty({ profile, source_inventory: inventory(document),
              document: { ...document, facts: { [fact]: { value, source_ref: { source: document.governing_documents[0], locator: 'p1 synthetic fact' } } } } }));
            run(id, `validate-${name}`, 'validate-document-facts', [`${name}.json`], dir, [{ path: '/errors', op: 'empty', value: true }]);
          }
        }
        run(id, 'list-document-facts', 'list-document-facts', [], source,
          Object.entries(allowed).map(([profile, facts]) => ({ path: `/${profile}`, op: 'members-equal', value: facts })));
      },
      'reader-purpose-and-carrier-refusal': (id) => {
        const document = quote();
        const raw = factsDocument(document);
        const dir = derive(SUITE, id, 'request.json', pretty({ profile: 'loan-quote-v1', document, source_inventory: inventory(document) }));
        derive(SUITE, id, 'document.uwx.md', raw);
        derive(SUITE, id, 'unknown-purpose.uwx.md', raw.replace('loan-quote-v1', 'vendor-purpose-v1'));
        derive(SUITE, id, 'two-carriers.uwx.md', raw + raw.slice(raw.indexOf('```json')));
        const read = (operation, name, check) => run(id, operation, 'read-document-facts', [name, 'request.json'], dir, [check]);
        read('read-document-facts', 'document.uwx.md', { path: '/document', ...frozenQuote });
        read('read-unknown-purpose', 'unknown-purpose.uwx.md', literal('/error/code', 'DF-001'));
        read('read-two-carriers', 'two-carriers.uwx.md', literal('/error/code', 'DF-011'));
        add(SUITE, id, 'parse-unknown-purpose', 'parse', ['unknown-purpose.uwx.md'], dir,
          asserts(null, [literal('/frontmatter/document_profile', 'vendor-purpose-v1')]), ['parse']);
      },
      'package-byte-semantic-roundtrip-and-tamper': (id) => {
        const { manifest, payloads } = packet();
        const wrongDigest = structuredClone(manifest);
        wrongDigest.members[1].semantic_digest = `sha256:${'0'.repeat(64)}`;
        const tampered = Buffer.from(payloads['source.txt']);
        tampered[0] = 0;
        const dir = write(id, 'clean', manifest, payloads);
        write(id, 'tampered-source', manifest, { ...payloads, 'source.txt': tampered });
        write(id, 'wrong-semantic-digest', wrongDigest, payloads);
        const at = `${rel(dir)}/clean`;
        run(id, 'read-encoded-package', 'read-document-facts-package', ['clean/manifest.json', 'current', '--encoded'], dir, [
          { path: '/document', ...frozenQuote },
          { path: '/manifest', op: 'equals', json_file: `${at}/manifest.json` },
          { path: '/payloads', op: 'present' },
          ...Object.keys(payloads).map((name) => ({ path: `/payloads/${token(name)}`, op: 'equals', base64_file: `${at}/${name}` })),
        ]);
        run(id, 'read-tampered-source', 'read-document-facts-package', ['tampered-source/manifest.json', 'current'], dir, [literal('/error/code', 'PKGVER-002')]);
        run(id, 'read-wrong-semantic-digest', 'read-document-facts-package', ['wrong-semantic-digest/manifest.json', 'current'], dir, [literal('/error/code', 'PKGVER-003')]);
      },
      'package-predecessor-and-async-snapshot': (id) => {
        const { manifest, payloads } = packet(true);
        const dir = write(id, 'history', manifest, payloads);
        write(id, 'unlinked-history', { ...manifest, links: manifest.links.filter((l) => l.type !== 'supersedes') }, payloads);
        const fresh = packet();
        write(id, 'current-only', fresh.manifest, fresh.payloads);
        const read = (operation, args, check) => run(id, operation, 'read-document-facts-package', args, dir, [check]);
        read('read-linked-predecessor', ['history/manifest.json', 'current'], literal('/document/supersedes', 'quote:qa-prior'));
        read('read-unlinked-predecessor', ['unlinked-history/manifest.json', 'current'], literal('/error/code', 'DF-014'));
        read('read-then-overwrite', ['current-only/manifest.json', 'current', '--overwrite-after-call'], { path: '/document', ...frozenQuote });
      },
    };
    const factsDocument = (doc) => `---\nuw_version: "3.0"\ndocument_profile: loan-quote-v1\ndocument_id: ${doc.document_id}\n---\n${block('document_facts', doc)}`;
    const sha256 = (body) => `sha256:${createHash('sha256').update(body).digest('hex')}`;
    /** The control's own packet: one evidence file and the current (and prior) quote. */
    function packet(history = false) {
      const doc = quote();
      const [evidence] = doc.governing_documents;
      const payloads = { 'source.txt': 'Synthetic quote source amount1000000USD fixed0.06 ceiling0.65.' };
      const manifest = { package_version: '1.0', package_id: 'qa:document-facts', members: [
        { id: evidence, role: 'source_evidence', path: 'source.txt', media_type: 'text/plain', sha256: sha256(payloads['source.txt']) }], links: [] };
      for (const id of history ? ['prior', 'current'] : ['current']) {
        const copy = id === 'prior' ? { ...doc, document_id: 'quote:qa-prior' } : history ? { ...doc, supersedes: 'quote:qa-prior', artifact_kind: 'amendment' } : doc;
        const path = `${id}.uwx.md`;
        payloads[path] = factsDocument(copy);
        manifest.members.push({ id, role: 'source_note', path, media_type: 'text/markdown', document_profile: 'loan-quote-v1', sha256: sha256(payloads[path]),
          semantic_digest: sha256(canonicalizeUWEnvelope(toUWEnvelope(parseUWFile(payloads[path])))) });
        manifest.links.push({ from: id, to: evidence, type: 'abstracts' });
      }
      if (history) manifest.links.push({ from: 'current', to: 'prior', type: 'supersedes' });
      return { manifest, payloads };
    }
    /** Each package is a directory of its own; returns the check's directory. */
    function write(id, name, manifest, payloads) {
      for (const [path, body] of Object.entries({ 'manifest.json': pretty(manifest), ...payloads })) derive(SUITE, `${id}/${name}`, path, body);
      return join(CONFORMANCE, 'runner', 'derived', SUITE, id);
    }
    for (const { id } of cases.filter((c) => c.operation === 'control')) {
      if (!controls[id]) throw new Error(`document-facts/${id}: control not restated`);
      controls[id](id);
    }
  },

  representations: ({ add, derive }) => {
    const empty = (path) => ({ path, op: 'empty', value: true });
    const clean = (path) => ({ path, op: 'no-errors' });
    const names = (dir, suffix) => readdirSync(dir).filter((name) => name.endsWith(suffix)).sort().map((name) => name.slice(0, -suffix.length));
    /** Codes a negative fixture must report; an empty list would assert nothing. */
    const frozenCodes = (path) => {
      const expected = json(path);
      if (!expected.expected_codes?.length) throw new Error(`${rel(path)}: no expected_codes`);
      return expected;
    };
    const reported = (path) => codes(path, 'includes', { baseline: '/expected_codes' });

    // ── Lite (UW_LITE_SPEC) ───────────────────────────────────────────────────
    const lite = join(CONFORMANCE, 'lite');
    const fixtures = join(lite, 'fixtures');
    const liteCase = (check, command, args, dir, expect) => add('lite', check, command, command, args, dir, expect);
    for (const id of names(fixtures, '.uw.md')) {
      const frozen = (suffix) => `conformance/lite/expected/${id}.${suffix}`;
      const one = (stage, command, file, checks) => liteCase(`${id} [${stage}]`, command, [`${id}.uw.md`], fixtures, asserts(file, checks));
      one('parse', 'read-lite', null, [clean('/issues')]);
      one('canonical', 'read-lite', null, [{ path: '/canonical', op: 'text-equals', text_file: frozen('canonical.json') }]);
      one('digest', 'read-lite', null, [{ path: '/canonical', op: 'sha256', text_file: frozen('digest.txt') }]);
      one('render', 'read-lite', null, [{ path: '/rendered', op: 'text-equals', text_file: frozen('rendered.uw.md') }]);
      one('render-roundtrip', 'reread-lite', null, [clean('/reread/issues'), { path: '/reread/canonical', op: 'equals', response: '/canonical' }]);
      one('compile-report', 'compile-lite', frozen('compile.json'), [same('/ok'), same('/report')]);
      one('uwx', 'compile-lite', null, [{ path: '/uwx', op: 'text-equals', text_file: frozen('uwx.md') }]);
      one('uwx-read', 'reread-compiled-lite', null, [literal('/representation', 'uwx-markdown'), { path: '/reread/canonical', op: 'equals', response: '/canonical' }]);
      one('projection-report', 'project-lite', frozen('projection.json'), [same('/report', '')]);
      one('projection', 'project-lite', null, [{ path: '/content', op: 'text-equals', text_file: frozen('projected.uw.md') }]);
    }
    for (const id of names(join(lite, 'malformed'), '.uw.md')) {
      const expected = frozenCodes(join(lite, 'malformed', `${id}.expected.json`));
      const refused = { path: '/error/code', op: 'one-of', baseline: '/expected_codes' };
      liteCase(`malformed/${id}`, expected.detect ? 'detect-representation' : 'read-lite', [`${id}.uw.md`], join(lite, 'malformed'),
        asserts(`conformance/lite/malformed/${id}.expected.json`, [expected.detect || expected.must_parse === false ? refused : reported('/issues')]));
    }
    for (const id of names(join(lite, 'compile'), '.uw.md')) {
      frozenCodes(join(lite, 'compile', `${id}.expected.json`));
      liteCase(`compile/${id}`, 'compile-lite', [`${id}.uw.md`], join(lite, 'compile'),
        asserts(`conformance/lite/compile/${id}.expected.json`, [clean('/issues'), literal('/ok', false), reported('/report/issues')]));
    }
    for (const { id, fixtures: group } of json(join(lite, 'equivalence.json')).groups) {
      // One digest is one canonical text. A pair is one comparison; more would need more cases.
      if (group.length !== 2) throw new Error(`equivalence/${id}: compare every fixture of the group`);
      liteCase(`equivalence/${id}`, 'read-lite', [`${group[0]}.uw.md`], fixtures, asserts(null, [{ path: '/canonical', op: 'equals', companion: '/canonical' }],
        { companion: { command: 'read-lite', args: [`${group[1]}.uw.md`] } }));
    }

    // ── Packages (RFC 0018) ───────────────────────────────────────────────────
    const packages = join(CONFORMANCE, 'packages');
    for (const id of names(join(packages, 'accept'), '.manifest.json')) {
      add('packages', `accept/${id}`, 'validate-package', 'validate-package', [`${id}.manifest.json`], join(packages, 'accept'), asserts(null, [empty('/errors')]));
    }
    for (const id of names(join(packages, 'reject'), '.manifest.json')) {
      frozenCodes(join(packages, 'reject', `${id}.expected.json`));
      add('packages', `reject/${id}`, 'validate-package', 'validate-package', [`${id}.manifest.json`], join(packages, 'reject'),
        asserts(`conformance/packages/reject/${id}.expected.json`, [reported('/errors')]));
    }
    // The reference runner's in-memory package. It sits one directory down, so a
    // member path given as an argument is never taken for a file name.
    const text = '---\nuw_version: "3.0"\ndeal_id: rt\n---\n';
    const pdf = Buffer.from([0x25, 0x50, 0x44, 0x46, 0xff, 0xfe, 0x00, 0x80]);
    const digest = (body) => `sha256:${createHash('sha256').update(body).digest('hex')}`;
    const manifest = {
      package_version: '1.0', package_id: 'pkg:roundtrip:1',
      members: [
        { id: 'deal:rt', path: 'records/rt.uwx.md', role: 'underwriting', media_type: 'text/vnd.uwmd.extended+markdown', sha256: digest(text) },
        { id: 'src:rt', path: 'sources/rt.pdf', role: 'source_evidence', media_type: 'application/pdf', sha256: digest(pdf) },
      ],
      links: [{ type: 'abstracts', from: 'deal:rt', to: 'src:rt' }],
    };
    const roundtrip = derive('packages', 'roundtrip', 'package/manifest.json', `${JSON.stringify(manifest, null, 2)}\n`);
    derive('packages', 'roundtrip', 'package/records/rt.uwx.md', text);
    derive('packages', 'roundtrip', 'package/sources/rt.pdf', pdf);
    derive('packages', 'roundtrip', 'tampered.txt', 'tampered\n');
    derive('packages', 'roundtrip', 'contents.json', `${JSON.stringify({ 'deal:rt': text, 'src:rt': 'MUST NOT APPEAR' }, null, 2)}\n`);
    const invariant = (id, command, args, checks) => add('packages', `invariant/${id}`, command, command, ['package/manifest.json', ...args], roundtrip, asserts(null, checks));
    invariant('deterministic-encoding', 'roundtrip-package', [], [{ path: '/archive', op: 'equals', response: '/repeat/archive' }]);
    invariant('binary-roundtrip', 'roundtrip-package', [], [{ path: `/payloads/${token('sources/rt.pdf')}`, op: 'equals', base64_file: `${rel(roundtrip)}/package/sources/rt.pdf` }]);
    invariant('verify-clean', 'roundtrip-package', [], [literal('/status', 'verified')]);
    invariant('verify-tampered', 'roundtrip-package', ['records/rt.uwx.md', 'tampered.txt'], [literal('/status', 'failed')]);
    invariant('context-omits-source-bytes', 'project-package-context', ['contents.json'], [
      { path: '/context', op: 'omits-text', value: 'MUST NOT APPEAR' }, { path: '/context/contents', op: 'present' }, { path: '/context/contents/src:rt', op: 'absent' }]);
    invariant('context-valid', 'project-package-context', ['contents.json'], [empty('/errors')]);

    // ── Composition (RFC 0021) ────────────────────────────────────────────────
    const composition = (kind) => dirs(join(CONFORMANCE, 'composition', kind)).map((id) => ({ id, dir: join(CONFORMANCE, 'composition', kind, id) }));
    const fragments = (dir) => readdirSync(join(dir, 'parts')).filter((name) => name.endsWith('.uwpart.md')).sort().map((name) => `parts/${name}`);
    const inline = (file) => ({ companion: { command: 'envelope-identity', args: [file] } });
    const resolved = (suite, check, record, dir, expect) => add(suite, check, 'resolve-composition', 'resolve-composition', [record, ...fragments(dir)], dir, expect);
    for (const { id, dir } of composition('resolve')) {
      const expected = json(join(dir, 'expected.json'));
      if (!expected.matches_inline) throw new Error(`resolve/${id}: has no inline twin`);
      for (const member of ['canonical', 'digest']) {
        resolved('composition', `resolve/${id} [${member}]`, 'record.uwx.md', dir, asserts('expected.json', [
          same('/status'), ...(expected.externalized ? [same('/externalized')] : []), { path: `/${member}`, op: 'equals', companion: `/${member}` },
        ], inline('inline.uwx.md')));
      }
    }
    for (const { id, dir } of composition('reject')) {
      resolved('composition', `reject/${id}`, 'record.uwx.md', dir, asserts(null, [
        { path: '/status', op: 'differs', value: 'resolved' }, codes('/issues', 'includes', { value: [json(join(dir, 'expected.json')).expected_code] })]));
    }
    for (const { id, dir } of composition('unresolved')) {
      const expected = json(join(dir, 'expected.json'));
      resolved('composition', `unresolved/${id}`, 'record.uwx.md', dir, asserts('expected.json', [
        same('/status'), codes('/issues', 'includes', { value: [expected.expected_code] }),
        ...(expected.section_remains_externalized ? [{ path: `/sections/${expected.section_remains_externalized}/external`, op: 'truthy' }] : []),
      ]));
    }
    for (const { id, dir } of composition('lite-projection')) {
      const expected = json(join(dir, 'expected.json'));
      const project = (check, expect) => add('composition', check, 'project-lite', 'project-lite', ['record.uwx.md'], dir, expect);
      project(`lite-projection/${id}`, asserts('expected.json', [
        same('/report/externalized_sections', '/externalized_sections'),
        ...(expected.lossy !== undefined ? [same('/report/lossy', '/lossy')] : []),
        ...(expected.omits_no_directive_paths ? [{ path: '/report/omitted_paths', op: 'no-item-contains', value: '.external.' }] : []),
      ]));
      if (expected.matches_inline_projection) {
        project(`lite-projection/${id} [content]`, asserts(null, [{ path: '/content', op: 'equals', companion: '/content' }],
          { companion: { command: 'project-lite', args: ['inline.uwx.md'] } }));
      }
    }

    // ── Standalone document kits (RFC 0048) ───────────────────────────────────
    const kit = join(ROOT, 'examples', 'standalone');
    const authored = join(kit, 'authored-2026-10-17');
    for (const id of ['lease-abstract-v1', 'source-note-v1', 'inline-deal', 'externalized-deal']) {
      add('standalone', `profiles/${id}`, 'validate', 'validate', [`${id}.uwx.md`, '--json'], authored, asserts(null, [clean('/issues')]), ['validate']);
    }
    for (const [dir, prefix, evidence] of [[kit, '', 'source:anchor-lease'], [authored, 'authored/', 'source:standalone:2026-10-17:anchor-lease']]) {
      const manifestPath = 'package/manifest.json';
      const { members } = json(join(dir, manifestPath));
      if (!members.some((m) => m.id === evidence && m.role === 'source_evidence')) throw new Error(`${rel(dir)}: no ${evidence}`);
      const contents = Object.fromEntries(members.filter((m) => m.role !== 'source_evidence').map((m) => [m.id, read(join(dir, 'package', m.path))]));
      const contentsName = 'contents.json';
      const contentsFile = `${rel(derive('standalone', prefix ? 'authored' : 'original', contentsName, `${JSON.stringify(contents, null, 2)}\n`))}/${contentsName}`;
      const up = rel(dir).split('/').map(() => '..').join('/');
      const check = (id, command, args, checks) => add('standalone', `${prefix}${id}`, command, command, args, dir, asserts(null, checks));
      check('lease-abstract/api-shape', 'validate-lease-abstract', ['lease-abstract.json'], [empty('/errors')]);
      check('fragments/standalone-parse', 'parse-fragments', fragments(dir), [{ path: '/part_ids', op: 'distinct-count', value: 5 }]);
      for (const member of ['canonical', 'digest']) {
        resolved('standalone', `${prefix}composition/inline-external-${member}`, 'externalized-deal.uwx.md', dir, asserts(null, [
          literal('/status', 'resolved'), { path: `/${member}`, op: 'equals', companion: `/${member}` }], inline('inline-deal.uwx.md')));
      }
      check('package/manifest', 'validate-package', [manifestPath], [empty('/errors')]);
      check('package/integrity', 'roundtrip-package', [manifestPath], [empty('/errors')]);
      check('package/context-boundary', 'project-package-context', [manifestPath, `${up}/${contentsFile}`], [
        empty('/errors'), literal(`/context/source_evidence/${token(evidence)}/status`, 'not_transferred'),
        { path: '/context', op: 'omits-text', value: 'Example source-evidence stand-in' }]);
    }
  },

  module: ({ add }) => {
    const modules = join(CONFORMANCE, 'modules');
    const CLAIM = ['module-load'];
    const manifests = (dir) => readdirSync(dir).filter((name) => name.endsWith('.module.json')).sort().map((name) => name.slice(0, -'.module.json'.length));
    const load = (check, operation, args, dir, expect) => add('modules', check, operation, 'load-module', args, dir, expect, CLAIM);
    const VERIFIER_HOST = ['--host-conformance', 'verifier'];
    const loads = asserts(null, [literal('/ok', true)]);

    // ── Manifests (Protocol §X.1) ─────────────────────────────────────────────
    for (const id of manifests(join(modules, 'accept'))) {
      load(`accept/${id}`, 'load-module', [`${id}.module.json`, ...VERIFIER_HOST], join(modules, 'accept'), loads);
    }
    for (const id of manifests(join(modules, 'reject'))) {
      const { host = {}, expected_codes } = json(join(modules, 'reject', `${id}.expected.json`));
      if (!expected_codes?.length) throw new Error(`modules/reject/${id}: no expected_codes`);
      const args = [`${id}.module.json`, ...(host.hostConformance ? ['--host-conformance', host.hostConformance] : []),
        ...(host.hostProfiles ? ['--host-profiles', host.hostProfiles.join(',')] : [])];
      load(`reject/${id}`, 'load-module', args, join(modules, 'reject'),
        asserts(`conformance/modules/reject/${id}.expected.json`, [literal('/ok', false), codes('/errors', 'includes', { baseline: '/expected_codes' })]));
    }

    // ── Registry declarations (Protocol §VII.3) ───────────────────────────────
    // That each manifest satisfies the schema concerns the fixture alone, so it is
    // checked here, when the cases are written.
    const schema = (name) => json(join(ROOT, 'spec', 'schemas', name));
    const ajv = new Ajv2020({ strict: false, validateFormats: false });
    ajv.addSchema(schema('module-signature.schema.json'));
    const fitsSchema = ajv.compile(schema('module-manifest.schema.json'));
    for (const id of dirs(join(modules, 'registry'))) {
      const dir = join(modules, 'registry', id);
      const { cases } = json(join(dir, 'expected.json'));
      for (const name of manifests(dir)) {
        if (!fitsSchema(json(join(dir, `${name}.module.json`)))) throw new Error(`registry/${id}: ${name}.module.json fails the manifest schema`);
        // Alone, a module may miss only its dependency.
        load(`registry/${id}`, `load-${name}-alone`, [`${name}.module.json`, ...VERIFIER_HOST], dir,
          asserts(null, [codes('/errors', 'subset-of', { value: ['PROTO-MOD-027'] })]));
      }
      cases.forEach((c, i) => {
        const order = c.expected_evaluation_order?.map((entry) => entry.split(':'));
        if (order?.some((entry) => entry.length !== 2)) throw new Error(`registry/${id}: unreadable evaluation order`);
        add('modules', `registry/${id}`, `load-registry-${c.order.join('-')}`, 'load-registry', ['../deal.uwx.md', ...c.order.map((name) => `${name}.module.json`)], dir,
          asserts('expected.json', c.expected_refusal ? [codes('/refused', 'set-equals', { baseline: `/cases/${i}/expected_refusal` })] : [
            { path: '/refused', op: 'absent' },
            ...Object.entries(c.expected_owners ?? {}).flatMap(([namespace, owners]) => Object.entries(owners).map(([name, owner]) => literal(`/owners/${namespace}/${token(name)}`, owner))),
            ...Object.entries(c.expected_view_model_display_names ?? {}).map(([name, display]) => literal(`/view_model_display_names/${token(name)}`, display)),
            ...(order ? ['module_id', 'calc_id'].map((member, n) => ({ path: '/evaluations', pluck: member, op: 'equals', value: order.map((entry) => entry[n]) })) : []),
            { path: '/evaluations', pluck: 'calc_id', op: 'distinct' },
            ...Object.entries(c.expected_calcs ?? {}).map(([name, value]) => literal(`/values/${token(name)}`, value)),
            ...(c.expected_codes ? [codes('/issues', 'set-equals', { baseline: `/cases/${i}/expected_codes` })] : []),
          ]), CLAIM);
      });
    }

    // ── Module-declared asset classes (RFC 0003, Protocol §X.2) ───────────────
    for (const id of dirs(join(modules, 'asset-classes'))) {
      const dir = join(modules, 'asset-classes', id);
      const expected = json(join(dir, 'expected.json'));
      const check = `asset-classes/${id}`;
      const when = (member, path) => (expected[member] ? [same(path, `/${member}`)] : []);
      load(check, 'load-module', ['module.json', ...VERIFIER_HOST], dir, loads);
      add('modules', check, 'resolve-asset-class', 'resolve-asset-class',
        ['deal.uwx.md', 'module.json', ...(expected.load_module ? ['--load'] : []), ...(expected.known_declarations ? ['--known-declaration'] : [])], dir,
        asserts('expected.json', [
          same('/status', '/expected_status'), ...when('expected_kind', '/kind'), ...when('expected_display_name', '/declaration/display_name'),
          ...when('expected_fallback', '/fallback'), ...when('expected_issue_code', '/issue/code'),
        ]), CLAIM);
      // Both rules are warnings or absent here, so `validate` exits 0.
      add('modules', check, 'validate', 'validate', ['deal.uwx.md', '--json'], dir, asserts('expected.json', [
        { ...codes('/issues', 'members-equal', { baseline: '/expected_validation_codes' }), only: ['INVALID-ASSET-CLASS', 'MOD-DEPENDENCY-UNDECLARED'] }]), ['validate']);
    }
  },

  // RFC 0010 block and RFC 0002 module signatures, RFC 0084 document signatures.
  integrity: ({ add }) => {
    const blocks = join(CONFORMANCE, 'signing', 'blocks');
    const chain = (suite, check, args, dir, expect, capabilities = ['integrity', 'signing']) => add(suite, check, 'verify-block-chain', 'verify-block-chain', args, dir, expect, capabilities);

    const broken = json(join(CONFORMANCE, 'documents', 'malformed', '04-broken-chain.expected.json'));
    if (!broken.expected_codes.every((code) => code.startsWith('INT-'))) throw new Error('04-broken-chain: only the chain reports INT codes');
    chain('documents', 'malformed/04-broken-chain', ['04-broken-chain.uwx.md'], join(CONFORMANCE, 'documents', 'malformed'),
      asserts('conformance/documents/malformed/04-broken-chain.expected.json', [codes('/issues', 'includes', { baseline: '/expected_codes' })]), ['integrity']);

    for (const id of dirs(blocks)) {
      if (existsSync(join(blocks, id, 'cli.expected.json'))) continue; // already a `verify` case
      const { keystore } = json(join(blocks, id, 'expected.json'));
      chain('signing', `blocks/${id}`, ['deal.uwx.md', ...(keystore ? [`../${keystore}`] : [])], join(blocks, id), asserts('expected.json', [
        same('/ok'), same('/signatures_present'), same('/signatures_verified'), codes('/issues', 'set-equals', { baseline: '/expected_codes' })]));
    }
    chain('signing', 'blocks/present-count is backend-independent', ['01-signed-valid/deal.uwx.md'], blocks, asserts(null, [
      { path: '/signatures_present', op: 'equals', companion: '/signatures_present' },
    ], { companion: { command: 'verify-block-chain', args: ['05-signed-no-backend/deal.uwx.md'] } }));

    for (const id of dirs(join(CONFORMANCE, 'signing', 'modules'))) {
      const dir = join(CONFORMANCE, 'signing', 'modules', id);
      const { keystore, policies, verdict } = json(join(dir, 'expected.json'));
      for (const [policy, want] of Object.entries(policies)) {
        add('signing', `modules/${id}`, `load-module-${policy}`, 'load-module',
          ['module.json', '--host-conformance', 'verifier', '--signature-policy', policy, '--keystore', `../${keystore}`], dir, asserts('expected.json', [
            same('/ok', `/policies/${policy}/ok`), ...(want.expected_codes ? [codes('/errors', 'includes', { baseline: `/policies/${policy}/expected_codes` })] : []),
          ]), ['module-load', 'module-signature-verification']);
      }
      add('signing', `modules/${id}`, 'verify-module-signature', 'verify-module-signature', ['module.json', `../${keystore}`], dir, asserts('expected.json', [
        same('/ok', '/verdict/ok'),
        ...(!verdict.ok ? [same('/reason', '/verdict/reason')]
          : [same('/kid', '/verdict/kid'), verdict.identity ? same('/identity', '/verdict/identity') : { path: '/identity', op: 'absent' }]),
      ]), ['module-signature-verification']);
    }

    const signatures = join(CONFORMANCE, 'document-signatures');
    for (const id of dirs(signatures).filter((name) => /^\d/.test(name))) {
      const dir = join(signatures, id);
      const expected = json(join(dir, 'expected.json'));
      if (expected.backend === 'none') {
        add('document-signatures', id, 'verify-document-signature', 'verify-document-signature', ['deal.uwx.md', 'signature.json'], dir,
          asserts('expected.json', [same('/state'), ...(expected.reason !== undefined ? [same('/reason')] : [])]), ['document-signature-verification']);
      }
      // Beside the `verify` case: with the trusted key, every block signature is still good.
      if (expected.backend === 'trusted') {
        const signed = read(join(dir, 'deal.uwx.md')).match(/```json uw:section=/g).length;
        chain('document-signatures', id, ['deal.uwx.md', '../keys/keystore.json'], dir, asserts(null, [literal('/signatures_verified', signed)]));
      }
    }
  },
};

export const CONVERTED_PROFILES = Object.keys(PROFILE_CASES);

export function addProfileCases(tools) {
  for (const build of Object.values(PROFILE_CASES)) build(tools);
}
