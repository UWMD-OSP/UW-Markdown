// Long-running reference host for the differential hunter.
//
// One JSON request per line on stdin, one JSON line back on stdout. Each
// command repeats what the `uwmd` command line does for a `.uwx.md` file with
// no adjacent institution file, using the built library, without the process
// start. The validation clock is fixed so that a run is reproducible.
import { createInterface } from 'node:readline';
import {
  CalcError, assessRecord, detectUWSourceRepresentation, parseUWFile, projectUWParse,
  validateUWFile, verifyCapitalStackDocument, verifyLeaseUpDocument, verifyReplacementFundingBindings,
  verifyReserveAccounts, verifyReserveDrawBindings, verifyStatedMetrics, verifyWaterfallDocument,
} from '../../packages/uwmd-core/dist/index.js';
import { verifyCashFlowDocument } from '../../packages/uwmd-core/dist/cli-cash-flows.js';

const CLOCK = Date.parse('2026-12-26T00:00:00Z');
Date.now = () => CLOCK;

/** `loadUWSourceFile` for the text of a structured file, without the file. */
function load(content, name) {
  try { detectUWSourceRepresentation(content, name); }
  catch (error) {
    if (!(name.toLowerCase().endsWith('.uwx.md') && typeof error?.code === 'string'
      && error.message.includes('must contain UWX structured section fences'))) throw error;
  }
  return parseUWFile(content);
}

const section = (verifier) => (content, name) => {
  try {
    const report = verifier(load(content, name), {});
    return { exit: report.status === 'failed' ? 1 : 0, out: report };
  } catch (error) {
    if (!(error instanceof CalcError)) throw error;
    return { exit: 1, out: { error: error.proto } };
  }
};

const COMMANDS = {
  parse(content, name) {
    detectUWSourceRepresentation(content, name);
    return { exit: 0, out: projectUWParse(load(content, name)) };
  },
  assess(content) {
    const report = assessRecord(content, {});
    return { exit: report.valid !== true || report.arithmetic === 'failed' ? 1 : 0, out: report };
  },
  async validate(content, name) {
    detectUWSourceRepresentation(content, name);
    const parsed = load(content, name);
    const structural = validateUWFile(parsed.raw || parsed);
    const binding = await verifyReplacementFundingBindings(parsed);
    const refuses = binding.state !== 'verified' && !(binding.state === 'not_checked' && binding.reason === 'not_applicable');
    return { exit: structural.errors.length > 0 || refuses ? 1 : 0,
      out: { ...structural, replacement_funding_verification: binding } };
  },
  'verify-metrics'(content, name) {
    const report = verifyStatedMetrics(load(content, name));
    return { exit: report.counts.failed > 0 ? 1 : 0, out: report };
  },
  'verify-cash-flows'(content, name) {
    try {
      const result = verifyCashFlowDocument(load(content, name), undefined);
      return { exit: result.exitCode, out: result.report };
    } catch (error) {
      if (error instanceof CalcError) return { exit: 1, out: { error: error.proto } };
      // The command line reports an unreadable source as one typed refusal.
      if (typeof error?.code === 'string') return { exit: 1, out: { error: { code: 'CALC-CF-SERIES', cause: error.code } } };
      throw error;
    }
  },
  'verify-capital-stack': section(verifyCapitalStackDocument),
  'verify-lease-up': section(verifyLeaseUpDocument),
  'verify-waterfall': section(verifyWaterfallDocument),
  async 'verify-reserve-accounts'(content, name) {
    const result = await verifyReserveAccounts(load(content, name));
    return { exit: result.state === 'failed' || result.state === 'unverifiable' ? 1 : 0, out: result };
  },
  async 'verify-reserve-draws'(content, name) {
    const result = await verifyReserveDrawBindings(load(content, name), undefined);
    return { exit: result.state === 'failed' || result.state === 'unverifiable' ? 1 : 0, out: result };
  },
};

async function run(command, content, name) {
  try {
    return await COMMANDS[command](content, name);
  } catch (error) {
    // A typed refusal is a message for the user (exit 1); anything else is a defect.
    if (error instanceof Error && typeof error.code === 'string') return { exit: 1, refused: error.code };
    return { crash: `${error?.name ?? 'Error'}: ${String(error?.message ?? error).slice(0, 300)}` };
  }
}

for await (const line of createInterface({ input: process.stdin, crlfDelay: Number.POSITIVE_INFINITY })) {
  if (!line) continue;
  const request = JSON.parse(line);
  // The command line reads the file as UTF-8 text without refusing bad bytes.
  const content = Buffer.from(request.b64, 'base64').toString('utf8');
  const name = request.name ?? 'document.uwx.md';
  const results = {};
  for (const command of request.commands ?? Object.keys(COMMANDS)) {
    const started = performance.now();
    results[command] = await run(command, content, name);
    results[command].ms = Math.round((performance.now() - started) * 100) / 100;
  }
  let text;
  // A non-finite number has no JSON spelling; keep it visible instead of null.
  try { text = JSON.stringify({ id: request.id, results }, (_key, value) => typeof value === 'number' && !Number.isFinite(value) ? `<${value}>` : value); }
  catch (error) { text = JSON.stringify({ id: request.id, results: { '*': { crash: `unserializable: ${error.message}` } } }); }
  process.stdout.write(`${text}\n`);
}
