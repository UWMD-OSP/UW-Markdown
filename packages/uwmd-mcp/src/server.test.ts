import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createServer } from './server.js';

const WRONG_CAP_RATE = readFileSync(resolve(__dirname, '../../../examples/verification/deal.wrong-cap-rate.uwx.md'), 'utf8');

describe('the MCP server', () => {
  const client = new Client({ name: 'test', version: '0.0.0' });
  beforeAll(async () => {
    const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();
    await createServer().connect(serverTransport);
    await client.connect(clientTransport);
  });
  afterAll(async () => { await client.close(); });

  it('lists exactly five read-only tools', async () => {
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(['uwmd_assess', 'uwmd_canonical_record', 'uwmd_explain_code', 'uwmd_validate', 'uwmd_verify']);
    for (const tool of tools) {
      expect(tool.inputSchema.additionalProperties, tool.name).toBe(false);
      expect(tool.annotations?.readOnlyHint, tool.name).toBe(true);
      expect(tool.annotations?.destructiveHint, tool.name).toBe(false);
      expect(tool.annotations?.openWorldHint, tool.name).toBe(false);
    }
  });

  it('exposes exact canonical text without parsing it through native numbers', async () => {
    const source = readFileSync(resolve(__dirname, '../../../conformance/vectors/patch/before.uwx.md'), 'utf8');
    const result = await client.callTool({name:'uwmd_canonical_record',arguments:{source}});
    expect(result.structuredContent?.canonical).toEqual(readFileSync(resolve(__dirname, '../../../conformance/vectors/patch/canonical.json'), 'utf8'));
  });

  it('assesses screening independently of later stage gaps', async () => {
    const source = readFileSync(resolve(__dirname, '../../../conformance/documents/fixtures/01-minimal-screening.uwx.md'), 'utf8');
    const result = await client.callTool({ name: 'uwmd_assess', arguments: { source, stage: 'term_sheet' } });
    expect(result.isError).toBeFalsy();
    expect(result.structuredContent).toMatchObject({
      valid: true, ready: false, stage: 'term_sheet', readiness: { scope: true, screening: true, term_sheet: false },
    });
    const [text] = result.content as Array<{ text: string }>;
    expect(JSON.parse(text!.text)).toEqual(result.structuredContent);
  });

  it('accepts the empty JSON pointer in a request', async () => {
    const requests = [{ check: 'custom', path: '' }];
    const result = await client.callTool({ name: 'uwmd_assess', arguments: { source: WRONG_CAP_RATE, requests } });
    expect(result.structuredContent).toMatchObject({ checks: expect.arrayContaining([expect.objectContaining({ path: '' })]) });
  });

  it('forwards requested periods and distinguishes unsupported rules from failed validation', async () => {
    const requests = [{ check: 'coverage', mode: 'compute', period: 'Y1' }];
    const result = await client.callTool({ name: 'uwmd_assess', arguments: { source: WRONG_CAP_RATE, requests } });
    expect(result.structuredContent).toMatchObject({
      checks: expect.arrayContaining([expect.objectContaining({ check: 'coverage', period: 'Y1' })]),
    });
    const source = '---\nuw_version: "9.9"\n---\n';
    const unknown = await client.callTool({ name: 'uwmd_assess', arguments: { source } });
    expect(unknown.structuredContent).toMatchObject({ valid: null, ready: null, checks: [], inventory: [] });
  });

  it('refuses arguments outside the advertised closed tool schema', async () => {
    const result = await client.callTool({ name: 'uwmd_verify', arguments: { source: WRONG_CAP_RATE, unexpected: true } });
    expect(result.isError).toBe(true);
    const [text] = result.content as Array<{ type: string; text: string }>;
    expect(text!.text).toMatch(/Input validation error/);
    expect(text!.text).toMatch(/unexpected/);
    expect(result.structuredContent).toBeUndefined();
  });

  it('returns structured content and the same value as JSON text', async () => {
    const result = await client.callTool({ name: 'uwmd_verify', arguments: { source: WRONG_CAP_RATE } });
    expect(result.isError).toBeFalsy();
    const structured = result.structuredContent;
    expect(structured).toMatchObject({ assessment: { valid: true, arithmetic: 'failed' } });
    const [text] = result.content as Array<{ type: string; text: string }>;
    expect(JSON.parse(text!.text)).toEqual(structured);
  });

  it('reports a refusal as isError with a code and no stack trace', async () => {
    const result = await client.callTool({ name: 'uwmd_validate', arguments: { source: '---\nuw_version: "9.9"\n---\n' } });
    expect(result.isError).toBe(true);
    expect(result.structuredContent).toMatchObject({ code: 'UNSUPPORTED_FORMAT_VERSION' });
    const [text] = result.content as Array<{ type: string; text: string }>;
    expect(text!.text).not.toMatch(/\bat \S+:\d+:\d+/);
  });
});
