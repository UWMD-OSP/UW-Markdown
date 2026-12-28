// Which checks can a changed file affect?
//
// One graph over the repository's code. An entry (a test file, a guard, a
// conformance suite) reaches
//   - the modules it imports, followed by name through re-export lists, so a
//     test of one function does not depend on every module of a package;
//   - the paths it names. String constants, templates, `join`, `resolve` and
//     `new URL` are evaluated as far as the text allows; an unknown part widens
//     the path to everything below the known part. A named program counts with
//     everything it loads.
// `dist/` paths stand for the sources that produce them. Every doubt adds a
// dependency: too many checks cost seconds, a missing one hides a fault.
import { createHash } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { join, posix } from 'node:path';

const ts = createRequire(new URL('../packages/uwmd-core/package.json', import.meta.url))('typescript');
const CODE = /\.(?:m?[jt]s|tsx)$/;
const BUILT = /^packages\/[^/]+\/dist(?:\/|$)/;
const packageDir = file => /^(?:packages|tools)\/[^/]+/.exec(file)?.[0] ?? '';
const isTest = file => /\.test\.\w+$/.test(file);

/** The source path a built path stands for; other paths unchanged. */
export function sourceOf(path) {
  const built = /^(packages\/[^/]+)\/dist(\/.*)?$/.exec(path);
  return built ? `${built[1]}/src${(built[2] ?? '').replace(/(?:\.d\.ts|\.js)(?:\.map)?$/, '.ts')}` : path;
}

// ── Reading one file ─────────────────────────────────────────────────────────

const PASS_THROUGH = new Set(['fileURLToPath', 'pathToFileURL', 'normalize', 'realpathSync', 'String']);
const calleeName = node => ts.isIdentifier(node) ? node.text : ts.isPropertyAccessExpression(node) ? node.name.text : '';

/** Evaluates path expressions of one file. A value is { at: 'repo' | 'any' | 'below', text, open }. */
function evaluator(source, file) {
  // Each scope's names: the initializer of a constant, or null when the value can vary.
  const scopes = new Map();
  const isScope = node => ts.isSourceFile(node) || ts.isBlock(node) || ts.isFunctionLike(node) || ts.isCaseBlock(node) || ts.isModuleBlock(node) || ts.isIterationStatement(node, false) || ts.isCatchClause(node);
  const declare = (name, from, value) => {
    if (!ts.isIdentifier(name)) { for (const e of name.elements) if (e.name) declare(e.name, from, null); return; }
    let scope = from;
    while (!isScope(scope)) scope = scope.parent;
    if (!scopes.has(scope)) scopes.set(scope, new Map());
    scopes.get(scope).set(name.text, value);
  };
  const gather = node => {
    if (ts.isVariableDeclaration(node)) declare(node.name, node.parent, (ts.getCombinedNodeFlags(node) & ts.NodeFlags.Const) && node.initializer ? node.initializer : null);
    if (ts.isParameter(node)) declare(node.name, node.parent, null);
    ts.forEachChild(node, gather);
  };
  gather(source);
  /** The initializer of the constant that an identifier means here. */
  const constant = node => {
    for (let at = node.parent; at; at = at.parent) if (scopes.get(at)?.has(node.text)) return scopes.get(at).get(node.text);
    return null;
  };
  // Too many alternatives count as unknown; their parts are then read one by one.
  const bounded = values => values.length > 64 ? [] : values;
  const known = new Map(); const busy = new Set();
  const repo = text => text.startsWith('..') ? [] : [{ at: 'repo', text: text === '.' || text === './' ? '' : text, open: false }];

  function concat(parts) {
    let values = [{ at: 'any', text: '', open: false }]; let some = false;
    for (const part of parts) {
      const next = typeof part === 'string' ? [{ at: 'any', text: part, open: false }] : evaluate(part);
      if (next.length || (typeof part === 'string' && part)) some = true;
      values = values.flatMap(v => {
        if (v.open) return [v];
        if (!next.length) return [{ ...v, open: true }];
        return next.map(n => n.at === 'repo' ? (v.text ? { ...v, open: true } : n) : { at: v.at, text: v.text + n.text, open: n.open });
      });
    }
    return some ? bounded(values) : [];
  }
  function joined(args) {
    let values; let some = false;
    for (const [i, arg] of args.entries()) {
      const next = ts.isSpreadElement(arg) ? [] : evaluate(arg);
      if (next.length) some = true;
      // A folder variable was named where it was built. What is joined to it lies below that.
      const below = !next.length && ts.isIdentifier(arg) && /^(?:dir|\w+Dir)$/.test(arg.text);
      if (i === 0) { values = next.length ? next : [{ at: below ? 'below' : 'any', text: '', open: false }]; some ||= below; continue; }
      values = values.flatMap(v => {
        if (v.open) return [v];
        if (!next.length) return [{ ...v, text: v.text ? `${v.text.replace(/\/$/, '')}/` : '', open: true }];
        return next.flatMap(n => {
          if (n.at === 'repo') return [n];
          const text = posix.join(v.text || '.', n.text || '.');
          return v.at === 'repo' ? repo(text).map(r => ({ ...r, open: n.open })) : [{ at: v.at, text: text === '.' ? '' : text, open: n.open }];
        });
      });
    }
    return some ? bounded(values) : [];
  }
  function evaluate(node) {
    if (known.has(node)) return known.get(node);
    if (busy.has(node)) return [];
    busy.add(node);
    const values = compute(node);
    busy.delete(node);
    known.set(node, values);
    return values;
  }
  function compute(node) {
    if (ts.isParenthesizedExpression(node) || ts.isAsExpression(node) || ts.isNonNullExpression(node) || ts.isAwaitExpression(node) || ts.isSatisfiesExpression(node)) return evaluate(node.expression);
    if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return [{ at: 'any', text: node.text, open: false }];
    if (ts.isTemplateExpression(node)) return concat([node.head.text, ...node.templateSpans.flatMap(s => [s.expression, s.literal.text])].filter(p => p !== ''));
    if (ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.PlusToken) return concat([node.left, node.right]);
    if (ts.isConditionalExpression(node)) return [...evaluate(node.whenTrue), ...evaluate(node.whenFalse)];
    if (ts.isIdentifier(node)) {
      if (node.text === '__dirname') return repo(posix.dirname(file));
      if (node.text === '__filename') return repo(file);
      const value = constant(node);
      return value ? evaluate(value) : [];
    }
    if (ts.isPropertyAccessExpression(node)) {
      if (ts.isMetaProperty(node.expression)) return node.name.text === 'dirname' ? repo(posix.dirname(file)) : ['url', 'filename'].includes(node.name.text) ? repo(file) : [];
      return ['href', 'pathname'].includes(node.name.text) ? evaluate(node.expression) : [];
    }
    if (ts.isNewExpression(node) && calleeName(node.expression) === 'URL' && node.arguments?.length === 2) {
      const [relative, base] = node.arguments;
      return evaluate(base).filter(b => b.at === 'repo').flatMap(b => {
        const from = b.text === '' || b.text.endsWith('/') ? b.text || '.' : posix.dirname(b.text);
        const rel = evaluate(relative);
        return rel.length ? rel.flatMap(r => repo(posix.join(from, r.text || '.')).map(v => ({ ...v, open: r.open }))) : [{ at: 'repo', text: from === '.' ? '' : from, open: true }];
      });
    }
    if (ts.isCallExpression(node)) {
      const name = calleeName(node.expression);
      if (PASS_THROUGH.has(name) && node.arguments.length) return evaluate(node.arguments[0]);
      if (name === 'dirname' && node.arguments.length === 1) return evaluate(node.arguments[0]).flatMap(v => v.at === 'repo' ? repo(posix.dirname(v.text.replace(/\/$/, '') || '.')) : [{ at: 'any', text: posix.dirname(v.text), open: false }]);
      if ((name === 'join' || name === 'resolve') && node.arguments.length && !ts.isArrayLiteralExpression(ts.isPropertyAccessExpression(node.expression) ? node.expression.expression : node)) return joined(node.arguments);
    }
    return [];
  }
  return { evaluate, constant };
}

/** Path values and identifiers used below `nodes`; constants count where they are used. */
function usesOf(nodes, { evaluate, constant }) {
  const names = new Set(); const values = [];
  const visit = node => {
    if (ts.isTypeNode(node) || ts.isInterfaceDeclaration(node) || ts.isTypeAliasDeclaration(node) || ts.isImportDeclaration(node) || (ts.isExportDeclaration(node) && node.moduleSpecifier)) return;
    if (ts.isPropertyAccessExpression(node) && !evaluate(node).length) { visit(node.expression); return; }
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      if (!node.initializer) return;
      const exported = ts.getCombinedModifierFlags(node) & ts.ModifierFlags.Export;
      if (constant(node.name) === node.initializer && evaluate(node.initializer).length && !exported) { inside(node.initializer); return; }
      visit(node.initializer); return;
    }
    if (ts.isIdentifier(node)) {
      names.add(node.text);
      values.push(...evaluate(node));
      return;
    }
    if (ts.isExpression(node)) {
      const found = evaluate(node);
      if (found.length) { values.push(...found); inside(node); return; }
    }
    ts.forEachChild(node, visit);
  };
  // Names used in an evaluated expression, and uses in the parts that were not evaluated.
  const inside = node => {
    if (ts.isIdentifier(node)) { names.add(node.text); return; }
    if (ts.isExpression(node) && !evaluate(node).length) { visit(node); return; }
    ts.forEachChild(node, inside);
  };
  for (const node of nodes) visit(node);
  return { names, values };
}

const dynamicImports = nodes => {
  const specs = [];
  const visit = node => {
    if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword && node.arguments[0] && ts.isStringLiteralLike(node.arguments[0])) specs.push(node.arguments[0].text);
    ts.forEachChild(node, visit);
  };
  nodes.forEach(visit);
  return specs;
};

function readFacts(file, text) {
  const source = ts.createSourceFile(file, text, ts.ScriptTarget.Latest, true);
  const evaluated = evaluator(source, file);
  const imports = []; const bindings = {}; const named = {}; const stars = []; const locals = new Set();
  for (const s of source.statements) {
    if (ts.isImportDeclaration(s)) {
      const spec = s.moduleSpecifier.text; const clause = s.importClause;
      if (!clause) { imports.push([spec, null]); continue; }
      if (clause.isTypeOnly) continue;
      if (clause.name) { imports.push([spec, 'default']); bindings[clause.name.text] = [spec, 'default']; }
      const b = clause.namedBindings;
      if (b && ts.isNamespaceImport(b)) { imports.push([spec, null]); bindings[b.name.text] = [spec, null]; }
      else if (b) for (const e of b.elements) if (!e.isTypeOnly) { const name = (e.propertyName ?? e.name).text; imports.push([spec, name]); bindings[e.name.text] = [spec, name]; }
    } else if (ts.isExportDeclaration(s)) {
      if (s.isTypeOnly) { if (s.exportClause && ts.isNamedExports(s.exportClause)) for (const e of s.exportClause.elements) locals.add(e.name.text); continue; }
      const spec = s.moduleSpecifier?.text; const clause = s.exportClause;
      if (!clause) stars.push(spec);
      else if (ts.isNamespaceExport(clause)) named[clause.name.text] = [spec, null];
      else for (const e of clause.elements) {
        const name = (e.propertyName ?? e.name).text;
        if (spec) named[e.name.text] = [spec, name];
        else if (bindings[name]) named[e.name.text] = bindings[name];
        else locals.add(e.name.text);
      }
    } else if (ts.isExportAssignment(s)) locals.add('default');
    else if (s.modifiers?.some(m => m.kind === ts.SyntaxKind.ExportKeyword)) {
      if (s.modifiers.some(m => m.kind === ts.SyntaxKind.DefaultKeyword)) locals.add('default');
      if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) { if (ts.isIdentifier(d.name)) locals.add(d.name.text); else for (const e of d.name.elements) if (e.name && ts.isIdentifier(e.name)) locals.add(e.name.text); }
      else if (s.name) locals.add(s.name.text);
    }
  }
  imports.push(...dynamicImports([source]).map(spec => [spec, null]));
  // Library sources open what a caller names or what sits beside them, so only
  // paths built from their own location count there, not every string.
  if (text.startsWith('// Path strings here are fixtures')) return { imports, named, stars, locals: [...locals], values: [] };
  const library = /^packages\/[^/]+\/src\//.test(file) && !isTest(file);
  return { imports, named, stars, locals: [...locals], values: usesOf([source], evaluated).values.filter(v => !library || v.at === 'repo') };
}

// ── The graph ────────────────────────────────────────────────────────────────

/** `files` lists the repository's paths; `cache` names a file for parsed facts, keyed by content. */
export function createGraph(root, files, { cache } = {}) {
  const present = new Set(files);
  const roots = new Set(files.map(f => f.split('/')[0]));
  const inPackage = new Set(files.filter(f => packageDir(f)).map(f => { const dir = packageDir(f); return `${dir}/${f.slice(dir.length + 1).split('/')[0]}`; }));
  for (const f of files) if (/^packages\/[^/]+\/src\//.test(f)) inPackage.add(`${packageDir(f)}/dist`);
  const code = files.filter(f => CODE.test(f));
  const manifests = new Map(files.filter(f => /^packages\/[^/]+\/package\.json$/.test(f)).map(f => { const m = JSON.parse(readFileSync(join(root, f), 'utf8')); return [m.name, { dir: posix.dirname(f), manifest: m }]; }));

  // Parsing depends on nothing but a file's name and text and this module.
  const reader = createHash('sha256').update(readFileSync(new URL(import.meta.url))).update(ts.version).digest('hex');
  let stored = {}; let changed = false;
  if (cache) { try { const saved = JSON.parse(readFileSync(cache, 'utf8')); if (saved.reader === reader) stored = saved.facts; } catch { /* no usable cache */ } }
  const facts = new Map();
  const factsOf = file => {
    if (!facts.has(file)) {
      if (!present.has(file) || !CODE.test(file)) facts.set(file, null);
      else {
        const text = readFileSync(join(root, file), 'utf8');
        const key = `${file}\0${createHash('sha256').update(text).digest('hex')}`;
        if (!stored[key]) { stored[key] = readFacts(file, text); changed = true; }
        facts.set(file, stored[key]);
      }
    }
    return facts.get(file);
  };

  const memo = fn => { const kept = new Map(); return (a, b) => { const key = `${a}\0${b}`; if (!kept.has(key)) kept.set(key, fn(a, b)); return kept.get(key); }; };
  const moduleTargets = memo((from, spec) => {
    if (spec.startsWith('.')) {
      const path = sourceOf(posix.join(posix.dirname(from), spec));
      const options = [path, path.replace(/\.js$/, '.ts'), path.replace(/\.jsx?$/, '.tsx'), `${path}.ts`, `${path}.tsx`];
      return [options.find(p => present.has(p)) ?? (from.startsWith('scripts/') ? path : path.replace(/\.js$/, '.ts'))];
    }
    const name = /^@[^/]+\/[^/]+|^[^/]+/.exec(spec)[0];
    const pack = manifests.get(name);
    if (!pack) return [];
    const sub = `.${spec.slice(name.length)}`;
    const targets = []; const collect = t => { if (typeof t === 'string') targets.push(t); else if (t) Object.values(t).forEach(collect); };
    collect(pack.manifest.exports?.[sub] ?? (sub === '.' ? pack.manifest.main : undefined));
    return [...new Set([`${pack.dir}/package.json`, ...targets.map(t => sourceOf(posix.join(pack.dir, t)))])];
  });

  const provides = memo((file, name) => providesIn(file, name, new Set()));
  const providesIn = (file, name, seen) => {
    if (seen.has(file)) return false;
    seen.add(file);
    const f = factsOf(file);
    return Boolean(f) && (Object.hasOwn(f.named, name) || f.locals.includes(name) || f.stars.some(s => moduleTargets(file, s).some(t => providesIn(t, name, seen))));
  };

  /** Repository paths a value can mean, for the file that holds it. */
  function pathsOf(file, value) {
    const found = [];
    const add = (path, open) => {
      const clean = path.replace(/^\.\//, '');
      if (clean === '' || clean === '.' || clean.startsWith('..')) return;
      const dir = packageDir(clean);
      if (!roots.has(clean.split('/')[0]) && !(open && !clean.includes('/'))) return;
      if (open && !clean.includes('/')) return;
      if (dir === clean.replace(/\/$/, '') && open) return;
      found.push({ path: sourceOf(clean), open: open && !/\/dist$/.test(clean), built: BUILT.test(clean) });
    };
    if (value.at === 'below') return found;
    if (value.at === 'repo') { add(value.text, value.open); return found; }
    const tokens = value.text.replaceAll('\\', '/').split(/[\s'"`,;()=]+/);
    tokens.forEach((token, i) => {
      if (!token || token.length > 300) return;
      if (tokens.length > 1 && !/[/.]/.test(token)) return; // a word in a sentence
      const open = value.open && i === tokens.length - 1; const pack = packageDir(file);
      const bases = token.startsWith('.') ? [posix.dirname(file), pack, ''] : ['', ...(pack ? [pack] : [])];
      for (const base of new Set(bases)) {
        const path = posix.join(base || '.', token);
        if (base === pack && pack && !token.startsWith('.') && !inPackage.has(`${pack}/${token.split('/')[0]}`)) continue;
        add(path, open);
      }
    });
    return found;
  }

  /** The paths of many values, each once: [{ path, open, programs }]. */
  function resolved(file, values) {
    const found = new Map();
    for (const value of values) for (const { path, open, built } of pathsOf(file, value)) {
      const key = open ? path : path.replace(/\/$/, '');
      const seen = found.get(`${open}${key}`);
      if (seen) { seen.built ||= built; continue; }
      // A program started from a directory of programs brings what it loads. A
      // single word may be any word; it still counts as the directory it names.
      const programs = !open && present.has(key) ? [key]
        : /^(?:conformance|scripts)\//.test(key) ? code.filter(c => c.startsWith(open ? key : `${key}/`)) : [];
      found.set(`${open}${key}`, { path: key, open, programs, built });
    }
    return [...found.values()];
  }
  const ownPaths = memo(file => resolved(file, factsOf(file).values));

  /** Everything reachable from starting imports and path values of `file`. */
  function walk(file, start) {
    const touched = new Set([file]); const done = new Set(); const exact = new Map(); const prefixes = new Map(); // path -> the file that names it
    let needsBuild = false;
    const mention = (from, paths) => {
      for (const { path, open, programs, built } of paths) {
        needsBuild ||= built;
        const named = open ? prefixes : exact;
        if (!named.has(path)) named.set(path, from);
        for (const program of programs) visit(program, null);
      }
    };
    const own = f => {
      if (done.has(`${f}\0own`)) return;
      done.add(`${f}\0own`);
      const known = factsOf(f);
      for (const [spec, name] of known.imports) {
        const targets = moduleTargets(f, spec);
        needsBuild ||= /\/dist\//.test(spec) || (!spec.startsWith('.') && targets.length > 0);
        for (const t of targets) visit(t, name);
      }
      mention(f, ownPaths(f));
    };
    const visit = (f, name) => {
      touched.add(f);
      const key = `${f}\0${name === null ? '*' : `name:${name}`}`;
      if (done.has(key) || done.has(`${f}\0*`)) return;
      done.add(key);
      const known = factsOf(f);
      if (!known) return;
      if (name !== null) {
        if (Object.hasOwn(known.named, name)) { const [spec, orig] = known.named[name]; for (const t of moduleTargets(f, spec)) visit(t, orig); return; }
        if (known.locals.includes(name)) { own(f); return; }
        const from = known.stars.flatMap(s => moduleTargets(f, s)).filter(t => { if (t.endsWith('.json')) touched.add(t); return provides(t, name); });
        if (from.length) { for (const t of from) visit(t, name); return; }
      }
      own(f);
      for (const [spec, orig] of Object.values(known.named)) for (const t of moduleTargets(f, spec)) visit(t, orig);
      for (const spec of known.stars) for (const t of moduleTargets(f, spec)) visit(t, null);
    };
    start(visit, mention);
    /** Why this entry depends on `path`; null when it does not. */
    const why = path => {
      const p = sourceOf(path);
      if (touched.has(p) || touched.has(path)) return 'loads it';
      for (const [start, from] of prefixes) if (p.startsWith(start)) return `${from} names ${start}…`;
      for (let dir = p; dir !== '.'; dir = posix.dirname(dir)) if (exact.has(dir)) return `${exact.get(dir)} names ${dir}`;
      return null;
    };
    return { touched, why, needsBuild, affectedBy: path => why(path) !== null };
  }

  return {
    code,
    reach: file => walk(file, visit => visit(file, null)),
    /** One entry per property of a top-level object: what that property's code can use. */
    members(file, table) {
      const source = ts.createSourceFile(file, readFileSync(join(root, file), 'utf8'), ts.ScriptTarget.Latest, true);
      const evaluated = evaluator(source, file); const declared = new Map(); let object;
      for (const s of source.statements) {
        if (ts.isFunctionDeclaration(s) && s.name) declared.set(s.name.text, [s]);
        if (ts.isVariableStatement(s)) for (const d of s.declarationList.declarations) if (ts.isIdentifier(d.name)) {
          declared.set(d.name.text, [d]);
          if (d.name.text === table) object = d.initializer;
        }
      }
      if (!object || !ts.isObjectLiteralExpression(object)) throw new Error(`${file}: no table ${table}`);
      const bindings = new Map();
      for (const s of source.statements) if (ts.isImportDeclaration(s) && s.importClause) {
        const spec = s.moduleSpecifier.text; const { name, namedBindings: b } = s.importClause;
        if (name) bindings.set(name.text, [spec, 'default']);
        if (b && ts.isNamespaceImport(b)) bindings.set(b.name.text, [spec, null]);
        else if (b) for (const e of b.elements) bindings.set(e.name.text, [spec, (e.propertyName ?? e.name).text]);
      }
      return new Map(object.properties.map(property => {
        const nodes = [property]; const seen = new Set([table]); const values = []; const used = new Set();
        for (let node = nodes.shift(); node; node = nodes.shift()) {
          const uses = usesOf([node], evaluated);
          values.push(...uses.values);
          for (const name of uses.names) {
            used.add(name);
            if (declared.has(name) && !seen.has(name)) { seen.add(name); nodes.push(...declared.get(name)); }
          }
          for (const spec of dynamicImports([node])) used.add(`\0${spec}`);
        }
        return [property.name.text, walk(file, (visit, mention) => {
          for (const name of used) {
            const [spec, orig] = name.startsWith('\0') ? [name.slice(1), null] : bindings.get(name) ?? [];
            if (spec) for (const t of moduleTargets(file, spec)) visit(t, orig);
          }
          mention(file, resolved(file, values));
        })];
      }));
    },
    /** Keep parsed facts of the files that still exist as they were read. */
    save() {
      if (!cache || !changed) return;
      const current = new Set([...facts].filter(([, f]) => f).map(([, f]) => f));
      mkdirSync(join(cache, '..'), { recursive: true });
      writeFileSync(cache, JSON.stringify({ reader, facts: Object.fromEntries(Object.entries(stored).filter(([, f]) => current.has(f))) }));
    },
  };
}
