// The frozen script runs its first 22 assertions before XML admission stops it.
// Require that exact failure, then exercise both carriers and the final two
// ordering checks here so the reserved names cannot mask an ordering defect.
import assert from 'node:assert/strict';
import {Session} from 'node:inspector/promises';
import {readFileSync} from 'node:fs';
import * as m from './probes/model.mjs';
import * as x from './probes/xml.mjs';
import * as c from './probes/csv.mjs';
import {xmlError, csvError, schemaError} from './variant-controls.mjs';

// The rejection precedes the script's results-file write. Count the executed
// results.push sites (including loop iterations) without modifying the probe.
const probe = new URL('./probes/reviewer/review-subjects.mjs', import.meta.url);
const script = readFileSync(probe, 'utf8');
const profiler = new Session();
profiler.connect();
let subjects = 0;
try {
  await profiler.post('Profiler.enable');
  await profiler.post('Profiler.startPreciseCoverage', {detailed:true, callCount:true});
  await assert.rejects(import(probe.href), {
    ...xmlError, stack: /review-subjects\.mjs:94:42\b/,
  });
  const coverage = await profiler.post('Profiler.takePreciseCoverage');
  const [module] = coverage.result.find(entry=>entry.url===probe.href).functions;
  assert.equal(module.isBlockCoverage, true);
  for (const {index} of script.matchAll(/results\.push\(/g)) {
    const range = module.ranges.findLast(r=>r.startOffset<=index && index<r.endOffset);
    subjects += range.count;
  }
  assert.equal(subjects, 22);
} finally {
  profiler.disconnect();
}

const packet = JSON.parse(readFileSync(new URL('./cases.json',import.meta.url),'utf8'));
const source = packet.source_cases.find(item=>item.name==='named-default-single').source;
const base = m.projectSource(source).model;
function tagged(names) {
  const blocks = names.map(variant => {
    const block = structuredClone(base.extensions.x_probe.block);
    if (variant === null) delete block.annotation.variant;
    else block.annotation.variant = variant;
    return {variant, block};
  });
  return {...base, extensions:{x_probe:{mode:'variants',blocks}}};
}

const names = [null, '', '/', 'annotation', 'content', 'default', '~', '\u{10000}', '\ue000'];
const original = tagged(names);
assert.throws(()=>m.validateModel(original), schemaError);
await assert.rejects(x.encodeXML(original), xmlError);
await assert.rejects(c.encodeCSV(original), csvError);

const lawful = names.with(3,'annotation_').with(4,'content_');
const control = tagged(lawful);
m.validateModel(control);
for (const carrier of [await x.decodeXML(await x.encodeXML(control)), await c.decodeCSV(await c.encodeCSV(control))]) {
  assert.deepEqual(carrier.extensions.x_probe.blocks.map(row=>row.variant), lawful);
  assert.equal(m.preimage(carrier), m.preimage(control));
}
subjects++;
for (const invalid of [names.toReversed(), [...names,names.at(-1)]]) {
  assert.throws(()=>m.validateModel(tagged(invalid)), schemaError);
}
for (const invalid of [lawful.toReversed(), [...lawful,lawful.at(-1)]]) {
  assert.throws(()=>m.validateModel(tagged(invalid)), {code:'ENVELOPE_INVALID_EXTENSION'});
  subjects++;
}
console.log(JSON.stringify({subjects}));
