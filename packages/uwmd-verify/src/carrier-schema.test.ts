import { encodeRecord } from './record-wire.js';
import { parseUWJson } from './uwjson.js';
import { parseUWFile } from './parser.js';
import { parseUWLite } from './lite.js';
import { stringifyUWXml } from './uwxml.js';
import { encodeUWCSVBundle } from './uwcsv.js';
import {describe,it,expect} from 'vitest';
import {readFileSync} from 'node:fs';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';
import {carrierSchemas} from './carrier-schema-data.js';
import {admitsCarrierSchema} from './carrier-schema.js';
const read = (path: string) => JSON.parse(readFileSync(new URL(`../../../${path}`,import.meta.url),'utf8'));
const block=read('spec/schemas/uwmd-block.schema.json');
const envelope=read('spec/schemas/uw-document-envelope.schema.json');
const ajv=new Ajv.default({strict:false,allErrors:true});addFormats.default(ajv);ajv.addSchema(block);const shape=ajv.compile(envelope);
const packet=read('conformance/rfc-0089/cases.json');
describe('full carrier schema admission',()=>{
  it('pins exact input-hash whitespace refusal in AJV and the executable mirror',()=>{
    const normal=packet.source_cases.find((x: any)=>x.name==='named-default-single').expected_model;
    for(const value of ['\n', `sha256:${'a'.repeat(64)}\n`, `sha256:${'a'.repeat(64)}\r\n`]) {
      const changed=structuredClone(normal);
      changed.extensions.x_probe.block.content._meta.integrity={input_hash:value};
      expect(shape(changed)).toBe(false);
      expect(admitsCarrierSchema(changed)).toBe(false);
    }
  });
  it('embeds the current normative schemas exactly',()=>expect(carrierSchemas).toEqual([envelope,block]));
  it('refuses silent growth beyond the executable schema vocabulary',()=>{
    const known=new Set(['$schema','$id','$ref','$defs','title','description','default','examples','type','const','enum','required','properties','propertyNames','additionalProperties','minProperties','minLength','minimum','pattern','format','allOf','anyOf','oneOf','not','if','then','else','contains','items','minItems']);
    function inspect(schema: any): void {
      if(typeof schema==='boolean')return;
      for(const [key,value] of Object.entries(schema)) {
        expect(known.has(key),key).toBe(true);
        if(['properties','$defs'].includes(key))Object.values(value as object).forEach(inspect);
        else if(['allOf','anyOf','oneOf'].includes(key))(value as any[]).forEach(inspect);
        else if(['propertyNames','additionalProperties','not','if','then','else','contains','items'].includes(key))inspect(value);
        else if(key==='format')expect(value).toBe('date-time');
      }
    }
    carrierSchemas.forEach(inspect);
  });
  it('agrees with AJV on frozen models and malformed schema boundaries',()=>{
    const normal=packet.source_cases.find((x: any)=>x.name==='named-default-single').expected_model;
    const cases=packet.source_cases.concat(packet.direct_models).map((x: any)=>x.expected_model);
    for(const mutate of [
      (m: any)=>{delete m.frontmatter.deal_name;},
      (m: any)=>{m.extensions.x_probe.block.content._role='invalid';},
      (m: any)=>{delete m.extensions.x_probe.block.content._meta.provenance;},
      (m: any)=>{m.extensions.x_probe.block.content._notes={};},
      (m: any)=>{m.extensions.x_probe.block.content._meta.lifecycle.revision=0;},
      (m: any)=>{m.extensions.x_probe.extra=true;},
      (m: any)=>{m.extensions.x_probe.block.annotation.extra=[];},
    ]) {const changed=structuredClone(normal);mutate(changed);cases.push(changed);}
    for(const field of ['generated_at','generator']) for(const value of [null,0,'','2026-02-29T00:00:00Z','2024-02-29T00:00:00Z','2026-10-23T12:00:00+03:00','2000-01-01 23:59:60Z']) cases.push({...normal,[field]:value});
    for(const value of cases) expect(admitsCarrierSchema(value)).toBe(shape(value));
  });
});

describe('RFC 0136 record admission', () => {
  const model = () => structuredClone(packet.source_cases.find((x: any) => x.name === 'named-default-single').expected_model);
  function check(value: unknown, valid: boolean) {
    expect(shape(value)).toBe(valid);
    expect(admitsCarrierSchema(value)).toBe(valid);
  }
  it.each(['annotation', 'content', 'prose'])('reserves %s only in variant positions', async name => {
    const doc = model();
    const peer = doc.extensions.x_probe.block;
    peer.content[name] = 'literal';
    check(doc, true);
    doc.sections.x_probe = { [name]: peer };
    check(doc, false);
    const escapedName = `\\u00${name.charCodeAt(0).toString(16)}${name.slice(1)}`;
    const escaped = JSON.stringify(encodeRecord(doc)).replace(`"x_probe":{"${name}":`, `"x_probe":{"${escapedName}":`);
    expect(escaped).toContain(escapedName);
    expect(() => parseUWJson(escaped)).toThrow(/ENVELOPE_INVALID_SCHEMA/);
    delete doc.sections.x_probe;
    peer.annotation.variant = name;
    check(doc, false);
    await expect(stringifyUWXml(doc)).rejects.toThrow();
    await expect(encodeUWCSVBundle(doc)).rejects.toThrow();
    delete peer.annotation.variant;
    doc.extensions.x_probe = { mode: 'variants', blocks: [{ variant: name, block: peer }] };
    check(doc, false);
    expect(() => parseUWFile(`---\nuw_version: "3.0"\n---\n\`\`\`json uw:section=x_probe superseded=true variant=${name}\n{}\n\`\`\``)).toThrow(/RESERVED_SELECTION_KEY/);
  });
  it('admits only declared scope values in full, Lite and Envelope inputs', () => {
    for (const [key, allowed] of Object.entries({ financing_scope: ['all_equity', 'financed'], distribution_scope: ['single_owner', 'waterfall'] })) {
      for (const value of [...allowed, 'other', null, false]) {
        const doc = model();
        doc.frontmatter[key] = value;
        const raw = `---\nuw_version: "3.0"\nuw_lite_version: "1.0"\n${key}: ${JSON.stringify(value)}\n---\n`;
        const valid = typeof value === 'string' && allowed.includes(value);
        check(doc, valid);
        for (const parse of [parseUWFile, parseUWLite]) {
          if (valid) expect(parse(raw).frontmatter[key]).toBe(value);
          else expect(() => parse(raw)).toThrow(/INVALID_FRONTMATTER_SCOPE/);
        }
      }
    }
  });
});
