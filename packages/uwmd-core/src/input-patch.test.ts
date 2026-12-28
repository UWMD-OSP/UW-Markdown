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

test.each(['\n', '\r\n'])('a leading BOM keeps exact patch offsets and untouched bytes (%j)', async eol => {
  const plain = source.replaceAll('\n', eol);
  const marked = `\uFEFF${plain}`;
  const preview = async (raw: string) => api.previewInputPatch(raw,
    { ...request, base: `sha256:${await sha256BytesHex(Buffer.from(raw))}` }, host);
  const baseline = await preview(plain);
  const result = await preview(marked);
  if (!baseline.ok || !result.ok) throw Error(JSON.stringify({ baseline, result }));
  expect(result.content).toBe(`\uFEFF${baseline.content}`);
  expect(await api.commitInputPatch(marked, result, result.approval)).toMatchObject({ ok: true, content: result.content });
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

test('a V.11 signature cannot be carried onto a successor', async () => {
  const signature = {alg:'ed25519',kid:'key',sig:'A'.repeat(86),signed_at:host.now};
  const integrity = {content_hash:'61471e97eb2e60e20c8a753abf1616ed540e01c4d27aa68f54407eb1eafff96a',parent_hash:null,signature};
  const raw = source.replace('"section": "rent_roll",',`"section": "rent_roll", "integrity":${JSON.stringify(integrity)},`);
  expect(await previewRaw(raw)).toMatchObject({ok:false,diagnostic:{code:'PATCH-03',params:{constraint:'policy'},
    path:'/sections/rent_roll/content/_meta/integrity/signature',message:expect.stringMatching(/signed.*re-sign/i)}});
});

test('human-authored provenance accepts host fields without placeholders', async () => {
  const raw = source.replaceAll(/ {6}"agent_(id|version)": null,\n/g,'').replaceAll(/,\n {6}"notes": null/g,'');
  const base = `sha256:${await sha256BytesHex(Buffer.from(raw))}`;
  const result = await api.previewInputPatch(raw,{...request,base},{...host,source:'agent/reviewer',agentId:'reviewer',agentVersion:'1',notes:'checked'});
  if (!result.ok) throw Error(JSON.stringify(result));
  expect(parseUWFile(result.content).sections.rent_roll).toMatchObject({meta:{provenance:{agent_id:'reviewer',agent_version:'1',notes:'checked'}}});
  expect(await api.commitInputPatch(raw,result,result.approval)).toMatchObject({ok:true});
  expect(await api.previewInputPatch(raw,{...request,base},{...host,notes:'checked'})).toMatchObject({ok:true});
});
test('a missing revision-one parent hash is stamped only on the successor', async () => {
  const prior = '61471e97eb2e60e20c8a753abf1616ed540e01c4d27aa68f54407eb1eafff96a';
  const raw = source.replace('"section": "rent_roll",',`"section": "rent_roll", "integrity":{"content_hash":"${prior}"},`);
  const result = await previewRaw(raw);
  if (!result.ok) throw Error(JSON.stringify(result));
  expect(parseUWFile(result.content).sections.rent_roll).toMatchObject({meta:{integrity:{parent_hash:prior}}});
  expect(result.content.match(/parent_hash/g)).toHaveLength(1);
});
test('null lease uses a unique tenant identity', async () => {
  const raw = source.replace('"lease_id":"L7"','"lease_id":null').replace('"tenant_id":"A","lease_id":"L8"','"tenant_id":"B","lease_id":"L8"');
  const base = `sha256:${await sha256BytesHex(Buffer.from(raw))}`;
  expect(await api.previewInputPatch(raw,{...request,base,ops:[{...request.ops[0],row:{tenant_id:'A'}}]},host)).toMatchObject({ok:true});
});

test.each(['abc','1e999','0.0000000000000000001'])('decimal precondition at target: %s', async value => {
  const op = request.ops[0];
  expect(await api.previewInputPatch(source,{...request,ops:[{...op,value}]},host)).toMatchObject({ok:false,
    diagnostic:{code:'PATCH-03',path:op.path,params:{constraint:'precondition'},message:expect.stringMatching(/decimal/i)}});
});
test('duplicate selection exposes matching row pointers', async () => {
  expect(await previewRaw(source.replace('"L8"','"L7"'))).toMatchObject({ok:false,diagnostic:{code:'PATCH-02',
    params:{candidate_paths:['/sections/rent_roll/content/tenants/0','/sections/rent_roll/content/tenants/1']}}});
});
test('invalid currency is a localized precondition', async () => {
  expect(await previewRaw(source.replace('USD','ZZZ'))).toMatchObject({diagnostic:{path:'/frontmatter/currency_code',params:{constraint:'precondition'}}});
});
test('invalid clock is host policy', async () => {
  expect(await api.previewInputPatch(source,request,{...host,now:'bad'})).toMatchObject({diagnostic:{path:'/host/now',params:{constraint:'policy'}}});
});
test('unencodable source is a validation refusal', async () => {
  expect(await previewRaw(`${source}\ud800`)).toMatchObject({diagnostic:{path:'/source',params:{constraint:'validation'}}});
});

// Byte-preservation controls: a source the patch cannot edit exactly is refused, never rewritten.
test.each(['"2026-01-15 10:00:00 UTC"',"'2026-01-15 10:00:00Z'",'" 2026-01-15T10:00:00Z "'])('a quoted last_modified with spaces is refused whole: %s', async stamp => {
  const raw = source.replace('last_modified: "2026-01-15T10:00:00Z"',`last_modified: ${stamp}`);
  expect(raw).not.toBe(source);
  const result = await previewRaw(raw);
  expect(result).toMatchObject({ok:false,diagnostic:{code:'PATCH-03',params:{constraint:'mapping'}}});
  expect(result).not.toHaveProperty('content');
});

const rollStart = source.indexOf('```json uw:section=rent_roll');
const rollEnd = source.indexOf('\n```',rollStart)+4;
const retired = source.slice(rollStart,rollEnd).replace('variant=commercial','variant=commercial superseded=true')
  .replace('"superseded": false','"superseded": true');
const retiredAfter = `${source.slice(0,rollEnd)}\n\nRetired roll kept for reference.\n\n${retired}${source.slice(rollEnd)}`;
test('a retired rent_roll after the current one keeps every byte when the current one is replaced', async () => {
  const result = await previewRaw(retiredAfter);
  if (!result.ok) throw Error(JSON.stringify(result));
  // The frozen successor of the same source without the retired block, with that block put back where it stood.
  const after = read('after.uwx.md');
  const end = after.indexOf('\n```',after.indexOf('```json uw:section=rent_roll'))+4;
  expect(result.content).toBe(`${after.slice(0,end)}\n\nRetired roll kept for reference.\n\n${retired}${after.slice(end)}`);
});
test('a retired rent_roll after a document-sourced one is refused, not reordered', async () => {
  const result = await previewRaw(retiredAfter.replaceAll('manual','document/roll'));
  expect(result).toMatchObject({ok:false,diagnostic:{code:'PATCH-03',path:'/candidate',params:{constraint:'validation'}}});
  expect(result).not.toHaveProperty('content');
});
