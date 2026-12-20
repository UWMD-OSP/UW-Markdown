// The MCP server: five read-only tools over the functions in tools.ts.
// Results follow the UW MCP binding's result rule (spec/bindings/UW_MCP_BINDING_v1.md
// §3): structured content plus the same value as one compact JSON text block;
// errors are `isError: true` with a structured code and no stack trace.

import { McpServer } from '@modelcontextprotocol/sdk/server/mcp.js';
import { z } from 'zod';
import { STAGE_REQUIREMENTS, type DealStage } from '@uwmd/verify';
import { canonicalSource, assessSource, ConnectorError, explainCode, validateSource, verifySource } from './tools.js';
import { CONNECTOR_VERSION } from './version.js';

type ToolResult = {
  content: Array<{ type: 'text'; text: string }>;
  structuredContent?: Record<string, unknown>;
  isError?: boolean;
};

function ok(value: object): ToolResult {
  return { content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value as Record<string, unknown> };
}

function refused(error: unknown): ToolResult {
  const e = error instanceof ConnectorError ? error : new ConnectorError('UWMD-MCP-INTERNAL', 'The record could not be processed.');
  const value = { code: e.code, message: e.message };
  return { content: [{ type: 'text', text: JSON.stringify(value) }], structuredContent: value, isError: true };
}

const READ_ONLY = { readOnlyHint: true, idempotentHint: true, destructiveHint: false, openWorldHint: false } as const;

const POINTER = z.string().regex(/^(?:\/(?:[^~/]|~[01])*)+$/);
const SOURCE = z.string().describe('The complete text of a .uwx.md record, frontmatter included.');

export function createServer(): McpServer {
  const server = new McpServer({ name: 'uwmd', version: CONNECTOR_VERSION });

  server.registerTool('uwmd_canonical_record', {
    title:'Canonical UW record', description:'Return canonical text and the raw source hash, without editing.',
    inputSchema:z.strictObject({source:SOURCE}),annotations:READ_ONLY,
  }, async ({source}) => {
    try { return ok(await canonicalSource(source)); } catch (error) { return refused(error); }
  });

  server.registerTool('uwmd_assess' , {
    title: 'Assess a UW Markdown record',
    description: 'Report record validity, stage readiness, inventory, check results and diagnostics. Supply a target stage, requested checks or intake units when known.',
    inputSchema: z.strictObject({
      source: SOURCE,
      stage: z.enum(Object.keys(STAGE_REQUIREMENTS) as DealStage[]).optional(),
      requests: z.array(z.strictObject({
        check: z.string().min(1), path: z.union([POINTER, z.literal('')]).optional(),
        mode: z.enum(['compare', 'compute']).optional(), period: z.string().min(1).optional(),
      })).optional(),
      intake: z.array(z.strictObject({ path: POINTER, unit: z.string().min(1) })).optional(),
    }),
    annotations: READ_ONLY,
  }, async ({ source, ...options }) => {
    try { return ok(assessSource(source, options)); } catch (error) { return refused(error); }
  });

  server.registerTool('uwmd_validate', {
    title: 'Validate a UW Markdown record',
    description: 'Validate a parsed record and return its assessment, including stage readiness, claim verdicts, pointer diagnostics and separate deal flags.',
    inputSchema: z.strictObject({ source: SOURCE }),
    annotations: READ_ONLY,
  }, async ({ source }) => {
    try { return ok(validateSource(source)); } catch (error) { return refused(error); }
  });

  server.registerTool('uwmd_verify', {
    title: 'Verify a UW Markdown record',
    description: 'Return the record assessment alongside independent hash-chain, provenance and replacement funding checks. Use the reported arithmetic without recomputing it.',
    inputSchema: z.strictObject({ source: SOURCE }),
    annotations: READ_ONLY,
  }, async ({ source }) => {
    try { return ok(await verifySource(source)); } catch (error) { return refused(error); }
  });

  server.registerTool('uwmd_explain_code', {
    title: 'Explain a UW Markdown diagnostic',
    description: 'Look up a diagnostic by code and optional capability. Returns its reason, action, parameter schema and available remediation.',
    inputSchema: z.strictObject({ code: z.string(), capability: z.string().min(1).optional() }),
    annotations: READ_ONLY,
  }, async ({ code, capability }) => {
    try { return ok(explainCode(code, capability)); } catch (error) { return refused(error); }
  });

  return server;
}
