#!/usr/bin/env node
// Reference adapter for the operations in conformance/runner/README.md.
//
// It loads files, calls one public library operation and prints what came back.
// It may rename or pick out a field. It never compares, never fills in a value
// the library did not return and never reads an expected file: the driver
// decides whether an answer is right.
//
//   node conformance/runner/reference-adapter.mjs <operation> <args...>
//
// UWMD_ADAPTER_MODULES names a node_modules directory to load the packages from
// instead of this workspace, so an installed release can be driven too.

import { readFileSync } from 'node:fs';
import { basename, dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const installed = process.env.UWMD_ADAPTER_MODULES;
const packageFile = (name, file) => pathToFileURL(installed
  ? join(resolve(installed), '@uwmd', name, 'dist', file)
  : join(HERE, '..', '..', 'packages', `uwmd-${name}`, 'dist', file)).href;
const uw = await import(packageFile('verify', 'index.js'));
const signing = () => import(packageFile('signing', 'index.js'));

const text = (path) => readFileSync(path, 'utf8');
const json = (path) => JSON.parse(text(path));
const base64 = (bytes) => Buffer.from(bytes).toString('base64');
const HOST = { hostConformance: 'verifier' };

/** Split `--name value` and bare `--name` options from positional arguments. */
function options(args, flags = []) {
  const positional = [];
  const named = {};
  for (let i = 0; i < args.length; i++) {
    if (!args[i].startsWith('--')) positional.push(args[i]);
    else if (flags.includes(args[i])) named[args[i].slice(2)] = true;
    else named[args[i].slice(2)] = args[++i];
  }
  return { positional, named };
}

/** A package manifest and the payload bytes beside it. */
function packageInput(manifestPath) {
  const manifest = json(manifestPath);
  const payloads = Object.fromEntries(manifest.members.map((m) => [m.path, new Uint8Array(readFileSync(join(dirname(manifestPath), m.path)))]));
  return { manifest, payloads };
}
const payloadBytes = (payloads) => Object.fromEntries(Object.entries(payloads).map(([path, bytes]) => [path, base64(bytes)]));

const envelope = (parsed) => uw.toUWEnvelope(parsed);
const identity = async (parsed) => ({
  canonical: uw.canonicalizeUWEnvelope(envelope(parsed)),
  digest: await uw.computeEnvelopeDigest(envelope(parsed)),
});
const calcContext = (path) => ({ parsed: uw.parseUWFile(text(path)), prior_results: {}, locale: 'en-US' });
const part = (path) => uw.parseUWPart(uw.parseUWFile(text(path), { filename: path }), { filename: basename(path) });

const operations = {
  // ── Sensitivity and stochastic ─────────────────────────────────────────────
  'evaluate-sensitivity': ([deal, declaration, ...probes]) => {
    const context = calcContext(deal);
    const result = uw.evaluateSensitivity(json(declaration), context);
    // Read after the sweep, from the same loaded document.
    const after = Object.fromEntries(probes.map((path) => [path,
      uw.evaluateCalc({ id: 'probe', label: 'probe', formula: path, deterministic: true }, context).value]));
    return { ...result, after };
  },
  'evaluate-stochastic': ([deal, declaration]) => {
    const context = calcContext(deal);
    const decl = json(declaration);
    const result = uw.evaluateStochastic(decl, context);
    return { ...result, repeat: { summary: uw.evaluateStochastic(decl, context).summary } };
  },

  // ── Portfolio ──────────────────────────────────────────────────────────────
  'validate-portfolio': ([path, entity]) => {
    const profile = json(path);
    return {
      errors: uw.validatePortfolioProfile(profile),
      uninterpreted: uw.uninterpretedPortfolioTypes(profile),
      edges: uw.getPortfolioRelationships(profile),
      ...(entity ? { touching: uw.getPortfolioRelationships(profile, entity) } : {}),
      profile,
    };
  },
  'project-package-edges': ([path]) => {
    const entityEdges = uw.projectPackageLinksToEntityEdges(json(path));
    const edges = uw.entityEdgesToPortfolioEdges(entityEdges);
    const entities = [...new Set(edges.flatMap((e) => [e.from, e.to]))].sort().map((id) => ({ id, type: 'document' }));
    return { edges, errors: uw.validatePortfolioProfile({ portfolio_version: '1.0', entities, edges }) };
  },
  'resolve-composite': ([path]) => {
    const { members, links, maxDepth, maxMembers, recordedDigests, actualDigests } = json(path);
    return uw.resolveComposite({
      members, links,
      ...(maxDepth ? { maxDepth } : {}),
      ...(maxMembers ? { maxMembers } : {}),
      ...(recordedDigests ? { recordedDigests: new Map(Object.entries(recordedDigests)) } : {}),
      ...(actualDigests ? { actualDigests: new Map(Object.entries(actualDigests)) } : {}),
    });
  },
  'verify-rollup': ([path]) => {
    const { aggregates, members } = json(path);
    return uw.verifyRollup(aggregates, members);
  },

  // ── Document facts ─────────────────────────────────────────────────────────
  'validate-document-facts': ([path]) => {
    const request = json(path);
    const errors = uw.validateDocumentFacts(request.profile, request.document, request.source_inventory);
    return { errors, request };
  },
  'project-document-facts': ([path, targetPath]) => {
    const request = json(path);
    const target = uw.parseUWFile(text(targetPath));
    const target_before = structuredClone(target);
    const { edits, report } = uw.projectDocumentFacts(request.profile, request.document, target, request.selection);
    return { edits, report, request, target_before, target_after: target };
  },
  'parse-document-facts': async ([path, rawPath]) => {
    const request = json(path);
    const answer = await answerOrRefusal(() => ({ document: uw.parseDocumentFactsJSON(request.profile, text(rawPath), request.source_inventory) }));
    return { ...answer, request };
  },
  'render-document-facts': ([path]) => {
    const request = json(path);
    const content = uw.renderDocumentFactsLite(request.profile, request.document, request.source_inventory);
    const compiled = uw.compileUWLite(uw.parseUWLite(content));
    return { content, compile: { ok: compiled.ok, issues: compiled.report.issues }, request };
  },
  'read-document-facts': ([documentPath, path]) => uw.parseDocumentFactsUWX(text(documentPath), json(path).source_inventory),
  'read-document-facts-package': async (args) => {
    const { positional: [manifestPath, member], named } = options(args, ['--encoded', '--overwrite-after-call']);
    const input = packageInput(manifestPath);
    const given = named.encoded ? uw.decodeUWDealPackageZip(await uw.encodeUWDealPackageZip(input)) : input;
    const pending = uw.readDocumentFactsPackage(given, member, []);
    if (named['overwrite-after-call']) for (const bytes of Object.values(given.payloads)) bytes.fill(0);
    const { document } = await pending;
    return { document, manifest: input.manifest, payloads: payloadBytes(input.payloads) };
  },
  'list-document-facts': () => Object.fromEntries(Object.entries(uw.DOCUMENT_FACT_DEFINITIONS).map(([profile, facts]) => [profile, Object.keys(facts)])),

  // ── Representations ────────────────────────────────────────────────────────
  'detect-representation': ([path]) => ({ representation: uw.detectUWSourceRepresentation(text(path), basename(path)).representation }),
  'read-lite': ([path]) => {
    const parsed = uw.parseUWLite(text(path));
    const errors = parsed.issues.some((i) => i.severity === 'error');
    // A document with error findings has no canonical form to state.
    return { issues: parsed.issues, ...(errors ? {} : { canonical: uw.canonicalizeUWLiteFinancial(parsed), rendered: uw.renderCanonicalUWLite(parsed) }) };
  },
  'reread-lite': ([path]) => {
    const parsed = uw.parseUWLite(text(path));
    const again = uw.parseUWLite(uw.renderCanonicalUWLite(parsed));
    return { canonical: uw.canonicalizeUWLiteFinancial(parsed), reread: { issues: again.issues, canonical: uw.canonicalizeUWLiteFinancial(again) } };
  },
  'compile-lite': ([path]) => {
    const parsed = uw.parseUWLite(text(path));
    const compiled = uw.compileUWLite(parsed);
    return { issues: parsed.issues, ok: compiled.ok, report: compiled.report, ...(compiled.ok ? { uwx: uw.stringifyUWX(compiled.envelope) } : {}) };
  },
  'reread-compiled-lite': ([path]) => {
    const { envelope: compiled } = uw.compileUWLite(uw.parseUWLite(text(path)));
    const uwx = `${uw.stringifyUWX(compiled).trimEnd()}\n`;
    return {
      representation: uw.detectUWSourceRepresentation(uwx, basename(path).replace(/\.uw\.md$/, '.uwx.md')).representation,
      canonical: uw.canonicalizeUWEnvelope(compiled),
      reread: { canonical: uw.canonicalizeUWEnvelope(envelope(uw.parseUWFile(uwx))) },
    };
  },
  'project-lite': ([path]) => {
    const source = text(path);
    const lite = uw.detectUWSourceRepresentation(source, basename(path)).representation === 'uw-lite-markdown';
    const from = lite ? uw.compileUWLite(uw.parseUWLite(source)).envelope : envelope(uw.parseUWFile(source));
    const { report, content } = uw.projectUWEnvelopeToLite(from);
    return { report, content };
  },
  'envelope-identity': ([path]) => identity(uw.parseUWFile(text(path))),
  'resolve-composition': async ([record, ...partPaths]) => {
    const parts = new Map();
    try {
      for (const path of partPaths) { const p = part(path); parts.set(p.part_id, p); }
    } catch (error) {
      if (typeof error.code !== 'string') throw error;
      return { status: 'refused', issues: [{ code: error.code }] };
    }
    const { status, externalized, issues, document } = uw.resolveComposition(uw.parseUWFile(text(record)), { parts });
    const sections = Object.fromEntries(Object.entries(document.sections).map(([id, entry]) => [id, ('annotation' in entry ? entry : Object.values(entry)[0])?.content]));
    return { status, externalized, issues, sections, ...(status === 'resolved' ? await identity(document) : {}) };
  },
  'parse-fragments': (paths) => ({ part_ids: paths.map((path) => part(path).part_id) }),
  'validate-lease-abstract': ([path]) => ({ errors: uw.validateLeaseAbstract(json(path)) }),
  'validate-package': ([path]) => ({ errors: uw.validateUWDealPackageManifest(json(path)) }),
  'roundtrip-package': async ([path, replacedMember, replacement]) => {
    const input = packageInput(path);
    const archive = await uw.encodeUWDealPackageZip(input);
    const again = await uw.encodeUWDealPackageZip(input);
    const decoded = uw.decodeUWDealPackageZip(archive);
    if (replacedMember) decoded.payloads[replacedMember] = new Uint8Array(readFileSync(replacement));
    const { status, errors } = await uw.verifyUWDealPackage(decoded);
    return { archive: base64(archive), repeat: { archive: base64(again) }, manifest: decoded.manifest, payloads: payloadBytes(decoded.payloads), status, errors };
  },
  'project-package-context': ([path, contentsPath]) => {
    const context = uw.projectUWDealPackageContext(json(path), { contents: json(contentsPath) });
    return { context, errors: uw.validateUWDealPackageContext(context) };
  },

  // ── Modules ────────────────────────────────────────────────────────────────
  'load-module': async (args) => {
    const { positional: [path], named } = options(args);
    const host = {
      ...(named['host-conformance'] ? { hostConformance: named['host-conformance'] } : {}),
      ...(named['host-profiles'] !== undefined ? { hostProfiles: named['host-profiles'].split(',').filter(Boolean) } : {}),
    };
    if (!named['signature-policy']) { const { ok, errors } = uw.loadModuleManifest(json(path), host); return { ok, errors }; }
    const { loadKeyStoreFile, createModuleSignatureVerifier } = await signing();
    const { ok, errors } = await uw.loadModuleManifestAsync(json(path), {
      ...host, signaturePolicy: named['signature-policy'], signatureVerifier: createModuleSignatureVerifier(await loadKeyStoreFile(named.keystore)),
    });
    return { ok, errors };
  },
  'load-registry': async ([deal, ...modulePaths]) => {
    let registry;
    try { registry = uw.createModuleRegistry({ modules: modulePaths.map(json), ...HOST }); }
    catch (error) {
      if (!error.errors) throw error;
      return { refused: error.errors };
    }
    // Which declaration is in effect is not public API (§VII.3 gives it no
    // consumer), so the reference reads it from the module that decides it.
    const { declarationOwnersOf } = await import(packageFile('verify', 'modules.js'));
    const owners = declarationOwnersOf(registry);
    const parsed = uw.parseUWFile(text(deal));
    const evaluations = uw.evaluateModuleCalculations(parsed, registry)
      .map(({ module_id, result }) => ({ module_id, calc_id: result.calc_id, value: result.value }));
    return {
      owners: Object.fromEntries(['sections', 'calculations', 'view_models'].map((ns) => [ns, Object.fromEntries(owners[ns])])),
      view_model_display_names: Object.fromEntries([...owners.view_models].map(([section, id]) => [section,
        registry.byId.get(id)?.view_models?.find((v) => v.section_id === section)?.display_name])),
      evaluations,
      values: Object.fromEntries(evaluations.map((e) => [e.calc_id, e.value])),
      issues: uw.validateAgainstModules(parsed, registry),
    };
  },
  'resolve-asset-class': (args) => {
    const { positional: [deal, modulePath], named } = options(args, ['--load', '--known-declaration']);
    const manifest = json(modulePath);
    const registry = uw.createModuleRegistry({ modules: named.load ? [manifest] : [], ...HOST });
    return uw.resolveAssetClass(uw.parseUWFile(text(deal)).frontmatter.asset_class, registry,
      named['known-declaration'] ? { knownDeclarations: manifest.declares_asset_classes } : {});
  },

  // ── Integrity ──────────────────────────────────────────────────────────────
  'verify-block-chain': async ([deal, keystore]) => {
    const backend = keystore ? await signing() : null;
    const { ok, issues, signatures_present, signatures_verified } = await uw.verifyChain(uw.parseUWFile(text(deal)),
      backend ? { signatureVerifier: backend.createBlockSignatureVerifier(await backend.loadKeyStoreFile(keystore)) } : {});
    return { ok, issues, signatures_present, signatures_verified };
  },
  'verify-module-signature': async ([path, keystore]) => {
    const { loadKeyStoreFile, createModuleSignatureVerifier } = await signing();
    return uw.verifyModuleSignature(json(path), { verifier: createModuleSignatureVerifier(await loadKeyStoreFile(keystore)) });
  },
  'verify-document-signature': ([deal, artifact]) => uw.verifyDocumentSignature(text(deal), json(artifact), {}),
};

export const OPERATIONS = Object.keys(operations);

/** A coded refusal is an answer. Anything else is a crash and exits 2. */
async function answerOrRefusal(call) {
  try { return await call(); }
  catch (error) {
    if (error instanceof Error && typeof error.code === 'string' && !error.code.startsWith('ERR_') && error.code !== 'ENOENT') return { error: { code: error.code } };
    throw error;
  }
}

async function main([operation, ...args]) {
  if (!Object.hasOwn(operations, operation ?? '')) throw new Error(`unknown adapter operation: ${operation}`);
  return answerOrRefusal(() => operations[operation](args));
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { process.stdout.write(`${JSON.stringify(await main(process.argv.slice(2)))}\n`); }
  catch (error) { process.stderr.write(`${error?.stack ?? error}\n`); process.exitCode = 2; }
}
