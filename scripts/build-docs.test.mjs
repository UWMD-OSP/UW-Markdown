// Path strings here are fixtures: they name pages that need not exist.
import assert from 'node:assert/strict';
import test from 'node:test';
import { isStatic, linkTarget } from './build-docs.mjs';

test('links resolve to pages as the site build resolves them', () => {
  const page = 'guide/tools.md';
  for (const [url, target] of [
    ['/spec/format', 'spec/format'], ['/spec/format.md#a', 'spec/format'], ['/about/', 'about/index'], ['./faq.html?x=1', 'guide/faq'],
    ['../spec/lite', 'spec/lite'], ['/a%20b', 'a b'], ['./check.py', 'guide/check.py'],
  ]) assert.equal(linkTarget(url, page), target, url);
  for (const url of ['https://example.com/x', 'mailto:a@example.com', '#part', '/schemas/x.json', '/file.pdf']) assert.equal(linkTarget(url, page), null, url);
});

test('only a template that prints fixed content counts as static', () => {
  assert.equal(isStatic('_createElementVNode("p", null, "text")'), true);
  for (const code of ['_toDisplayString(_ctx.a.b)', '_resolveComponent("Card")', '_ctx.open']) assert.equal(isStatic(code), false, code);
});
