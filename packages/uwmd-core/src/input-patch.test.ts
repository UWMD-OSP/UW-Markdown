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

test('map shape, fallback tenant ID, scale change and two simultaneous replacements', async () => {
  const raw = source.replace('"rent_roll_type":', '"_role":"primary", "rent_roll_type":').replace('"tenant_id":"A","lease_id":"L8"','"tenant_id":"B"');
  const base = `sha256:${await sha256BytesHex(Buffer.from(raw))}`;
  const op = request.ops[0];
  const path = op.path.replace('/content','/commercial/content');
  const ops = [{...op,path,value:'120000.0'},{...op,path:path.replace('/0/','/1/'),row:{tenant_id:'B'},value:'0'}];
  const result = await api.previewInputPatch(raw,{...request,base,ops},host);
  if (!result.ok) throw Error(JSON.stringify(result));
  expect(result.content).toContain('"base_rent_annual":120000.0}');
  expect(result.content).toContain('"base_rent_annual":0}');
  expect(await api.previewInputPatch(raw,{...request,base},host)).toMatchObject({ok:false});
  expect(await api.previewInputPatch(raw,{...request,base,ops:[ops[0],{...ops[1],revision:3}]},host)).toMatchObject({ok:false});
});

async function previewRaw(raw: string) {
  const base = `sha256:${await sha256BytesHex(Buffer.from(raw))}`;
  return api.previewInputPatch(raw,{...request,base},host);
}

test('refuses stale bases, forged manifests, ambiguous rows and invalid host authority', async () => {
  const op = request.ops[0];
  for (const bad of [null,{...request,ops:[]},{...request,extra:true},{...request,ops:[{...op,metadata:true}]},
    {...request,ops:[{...op,value:'1e999'}]}]) {
    expect(await api.previewInputPatch(source,bad,host)).toMatchObject({ok:false,diagnostic:{code:'PATCH-03'}});
  }
  expect(await api.previewInputPatch(`${source} `,request,host)).toMatchObject({ok:false,diagnostic:{code:'PATCH-01'}});
  expect(await api.previewInputPatch(source,{...request,ops:[{...op,path:op.path.replace('/0/','/9/')}]},host)).toMatchObject({ok:false,diagnostic:{code:'PATCH-02'}});
  for (const change of [{actor:''},{agentId:'unexpected'},{source:'document/roll'},{now:'2026-12-20'}]) {
    expect(await api.previewInputPatch(source,request,{...host,...change})).toMatchObject({ok:false,diagnostic:{code:'PATCH-03'}});
  }
  for (const raw of [source.replace('currency_code: USD',''),source.replace('last_modified:', 'x_last_modified:'),
    source.replaceAll('v=1 confidence=medium','v=3 confidence=medium'),source.replace('"lease_id":"L8"','"lease_id":"L7"'),
    source.replace('"rent_roll_type": "commercial"','"rent_roll_type": "multifamily"'),source.replaceAll('"actor": "test-fixture",','')]) {
    expect(raw).not.toBe(source);
    expect(await previewRaw(raw)).toMatchObject({ok:false});
  }
  const result = await api.previewInputPatch(source,request,{...host,notes:'reviewed'});
  if (!result.ok) throw Error(JSON.stringify(result));
  expect(result.content).toContain('"notes": "reviewed"');
  expect(await api.commitInputPatch(source,{...result},result.approval)).toMatchObject({ok:false});
});

test('V.9 block hash is distinct from raw base, and the successor binds the retained prior', async () => {
  // Independently computed over sorted compact payload JSON, excluding _meta per V.9.
  const prior = '61471e97eb2e60e20c8a753abf1616ed540e01c4d27aa68f54407eb1eafff96a';
  const next = 'fce7050c117304af701b407bcd742c99592017ee9ddfa3792a3e408a3fd07d34';
  const raw = source.replace('"section": "rent_roll",',`"section": "rent_roll", "integrity":{"content_hash":"${prior}","parent_hash":null},`);
  expect(await previewRaw(raw.replace(prior,next))).toMatchObject({ok:false});
  const result = await previewRaw(raw);
  if (!result.ok) throw Error(JSON.stringify(result));
  expect(result.content).toContain(`"content_hash":"${next}","parent_hash":"${prior}"`);
  expect(result.content).toContain(`"content_hash":"${prior}","parent_hash":null`);
  expect(await api.commitInputPatch(raw,result,result.approval)).toMatchObject({ok:true,content:result.content});
});
