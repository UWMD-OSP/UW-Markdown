import { readFileSync } from 'node:fs';
import { expect, test } from 'vitest';
import { sha256BytesHex, parseUWFile } from '@uwmd/verify';
import * as api from './editor.js';

const read = (name: string) => readFileSync(new URL(`../../../conformance/vectors/patch/${name}`,import.meta.url),'utf8');
const source = read('before.uwx.md');
const request = JSON.parse(read('request.json'));
const host = {source:'manual',actor:'test-fixture',now:'2026-12-20T00:00:00.000Z'};
test('only the approved byte manifest can commit', async () => {
  const result = await api.previewInputPatch(source,request,host);
  if (!result.ok) throw Error(JSON.stringify(result));
  expect(result.manifest).toEqual(JSON.parse(read('manifest.json')));
  expect(result.content).toBe(read('after.uwx.md'));
  expect(await api.commitInputPatch(source,result,result.approval)).toMatchObject({ok:true,content:result.content});
  expect(await api.commitInputPatch(`${source} `,result,result.approval)).toMatchObject({ok:false,diagnostic:{code:'PATCH-01'}});
  expect(await api.commitInputPatch(source,result,'bad')).toMatchObject({ok:false,diagnostic:{code:'PATCH-03'}});
});
test('atomic rejection and no-op', async () => {
  const op = request.ops[0];
  for (const [change,code] of [[{test:'120000'},'PATCH-03'],[{row:{tenant_id:'A'}},'PATCH-02'],[{unit:'USD/month'},'UNIT-01'],[{path:'/frontmatter'},'PATCH-03']] as const) {
    expect(await api.previewInputPatch(source,{...request,ops:[{...op,...change}]},host)).toMatchObject({ok:false,diagnostic:{code}});
  }
  expect(await api.previewInputPatch(source,{...request,ops:[op,op]},host)).toMatchObject({ok:false,diagnostic:{code:'PATCH-03'}});
  expect(await api.previewInputPatch(source,{...request,ops:[{...op,value:op.test}]},host)).toMatchObject({ok:true,content:source,manifest:[]});
});
test('document source: supersede one occurrence, preserve sibling bytes', async () => {
  const raw = source.replaceAll('manual','document/roll').replaceAll('\n','\r\n');
  const base = `sha256:${await sha256BytesHex(Buffer.from(raw))}`;
  const result = await api.previewInputPatch(raw,{...request,base},host);
  if (!result.ok) throw Error(JSON.stringify(result));
  expect(parseUWFile(result.content).superseded.rent_roll).toHaveLength(1);
  expect(result.content.match(/9007199254740993/g)).toHaveLength(2);
  expect(result.content.match(/120000\.00/g)).toHaveLength(3);
});
