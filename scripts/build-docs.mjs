#!/usr/bin/env node
// Build the documentation site, or check single pages of it.
//
//   node scripts/build-docs.mjs                     what `npm run docs:build` runs
//   node scripts/build-docs.mjs --pages a.md b.md   those repository files only
//
// A page fails the site build when its Markdown or template does not compile or
// when it links a page that does not exist. Both are checked here with the
// site's own renderer, configuration and page list. A page that computes
// something while it renders needs the real build, and gets it.
import { spawnSync } from 'node:child_process';
import { existsSync, readFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { posix, relative, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = resolve(fileURLToPath(new URL('..', import.meta.url)));
const SITE = resolve(ROOT, 'tools/docs-site');
const slash = path => path.replaceAll('\\', '/');

// The site generator's own list. Any other ending, `.py` for one, is a page to it.
const ASSETS = new Set('3g2,3gp,aac,ai,apng,au,avif,bin,bmp,cer,class,conf,crl,css,csv,dll,doc,eps,epub,exe,gif,gz,ics,ief,jar,jpe,jpeg,jpg,js,json,jsonld,m4a,man,mid,midi,mjs,mov,mp2,mp3,mp4,mpe,mpeg,mpg,mpp,oga,ogg,ogv,ogx,opus,otf,p10,p7c,p7m,p7s,pdf,png,ps,qt,roff,rtf,rtx,ser,svg,t,tif,tiff,tr,ts,tsv,ttf,txt,vtt,wav,weba,webm,webp,woff,woff2,xhtml,xml,yaml,yml,zip'.split(','));

/** The page a link leads to, by the site build's rule; null for assets and other sites. */
export function linkTarget(url, page) {
  if (/^(?:[a-z][a-z0-9+.-]*:|\/\/|#)/i.test(url)) return null;
  const { pathname } = new URL(url, 'http://site.invalid');
  if (ASSETS.has(pathname.split('.').pop().toLowerCase())) return null;
  let path = url.replace(/[?#].*$/, '').replace(/\.(?:html|md)$/, '');
  if (path.endsWith('/')) path += 'index';
  return decodeURIComponent(path.startsWith('/') ? path.slice(1) : posix.join(posix.dirname(page), path));
}

/** Whether compiled template code only prints fixed content. */
export const isStatic = code => !/_ctx\.|_toDisplayString|_resolveComponent|_resolveDynamicComponent|_resolveDirective|\$setup|\$data|\$props/.test(code);

function run(...args) {
  const result = spawnSync(process.execPath, args, { cwd: SITE, encoding: 'utf8', maxBuffer: 1 << 28 });
  if (result.status !== 0) { console.error(`${result.error?.message ?? ''}${result.stdout}${result.stderr}`); process.exit(1); }
  return result;
}
const build = () => run(resolve(SITE, 'node_modules/vitepress/bin/vitepress.js'), 'build');

async function checkPages(sources) {
  const load = createRequire(resolve(SITE, 'package.json'));
  const { createMarkdownRenderer, resolveConfig } = await import(pathToFileURL(resolve(SITE, 'node_modules/vitepress/dist/node/index.js')));
  const { compileTemplate, parse } = load('vue/compiler-sfc');
  const config = await resolveConfig(SITE, 'build', 'production');
  const render = await createMarkdownRenderer(config.srcDir, config.markdown, config.site.base, config.logger);
  const known = new Set(config.pages.map(p => slash(p).replace(/\.md$/, '')));
  const texts = new Map(config.pages.map(p => [slash(p), readFileSync(resolve(config.srcDir, p), 'utf8')]));
  const problems = []; let checked = 0;
  for (const source of sources) {
    const pages = [...texts].filter(([page, text]) => `tools/docs-site/${page}` === source || text.includes(`repositorySource: ${JSON.stringify(source)}\n`)).map(([page]) => page);
    // Not a page this check knows how to find: let the site decide.
    if (!pages.length) return { rebuild: `${source} is not one page of the site` };
    for (const page of pages) {
      const file = resolve(config.srcDir, page);
      const env = { path: slash(file), relativePath: page, cleanUrls: config.cleanUrls, includes: [], realPath: slash(file) };
      const html = await render.render(texts.get(page), env);
      if (env.sfcBlocks?.scripts?.length || /<!--\s*@include:/.test(texts.get(page))) return { rebuild: `${page} has code or includes` };
      await config.transformPageData?.({ title: env.title ?? '', description: '', frontmatter: env.frontmatter ?? {}, headers: [], relativePath: page, filePath: page }, { siteConfig: config });
      const parsed = parse(`<template><div>${html}</div></template>`, { filename: page });
      const compiled = parsed.errors.length ? parsed : compileTemplate({ source: parsed.descriptor.template.content, filename: page, id: page });
      for (const error of compiled.errors) problems.push(`${page}: ${error.message ?? error}`);
      if (!compiled.errors.length && !isStatic(compiled.code)) return { rebuild: `${page} computes content while it renders` };
      for (const url of env.links ?? []) {
        const target = linkTarget(url, page);
        const ignored = [config.ignoreDeadLinks].flat().some(rule => rule === true || (rule instanceof RegExp && rule.test(url.replace(/[?#].*$/, ''))));
        if (target !== null && !known.has(target) && !existsSync(resolve(SITE, 'public', `${target}.html`)) && !ignored) problems.push(`${page}: dead link ${url}`);
      }
      checked++;
    }
  }
  return { problems, checked };
}

async function main(args) {
  if (args.length && args[0] !== '--pages') { console.error(`Unknown argument: ${args[0]}`); return 2; }
  if (!existsSync(resolve(SITE, 'node_modules/vitepress'))) { console.error(`The site's packages are not installed. Run: npm ci --prefix ${slash(relative(ROOT, SITE))}`); return 1; }
  run('scripts/prebuild.mjs');
  if (!args.length) { build(); console.log('Docs site built'); return 0; }
  if (args.length === 1) { console.log('Sources copied; no page changed'); return 0; }
  const { rebuild, problems, checked } = await checkPages(args.slice(1));
  if (rebuild) { console.log(`Building the site: ${rebuild}`); build(); return 0; }
  for (const problem of problems) console.error(problem);
  console.log(`${checked} pages checked, ${problems.length} problems`);
  return problems.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) process.exitCode = await main(process.argv.slice(2));
