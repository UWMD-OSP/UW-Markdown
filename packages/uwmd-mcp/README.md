# @uwmd/mcp

A [Model Context Protocol](https://modelcontextprotocol.io) connector that lets an
AI agent validate and verify a UW Markdown (`.uwx.md`) record. Every result is
computed by `@uwmd/verify`, the standard's reference implementation. The agent
reads the results; it does no financial math.

> **Not yet published.** This package is `private` until the public launch. It
> is built and tested in the repository; listing it on npm and the MCP
> registries is a launch-day step for the owner.

## Tools

All four are read-only (`readOnlyHint`, no network, no files). Each takes the
record's text, not a path.

| Tool | Input | Returns |
|---|---|---|
| `uwmd_assess` | `source` and optional `stage`, `requests`, `intake` | The record assessment with independent validity, stage readiness, inventory, arithmetic, checks, diagnostics, flags and skipped checks |
| `uwmd_validate` | `source` | The assessment after successful parsing |
| `uwmd_verify` | `source` | `assessment`, hash-chain integrity, provenance and replacement-funding verification |
| `uwmd_explain_code` | case-exact `code` and optional `capability` | Registry reason, action, severity, parameter schema and available remediation |

Each request names a `check` and can supply a `path`, `period` and `mode` (`compare` or `compute`).
Each intake entry supplies a `path` and `unit`. Paths are JSON Pointers into the Envelope.
An unsupported rule set gives `valid: null` on `uwmd_assess`. Both validation and verification
refuse unsupported versions before processing the record.

Results follow the [UW MCP binding](../../spec/bindings/UW_MCP_BINDING_v1.md)'s
result rule (§3): structured content plus the same value as one JSON text block.
A refusal (an unparseable record, an unsupported version, a record over 5 MiB (5 × 1024 × 1024 bytes)) is
`isError: true` with a structured `code` and no stack trace. Signatures are
counted but not checked: the connector holds no key store. The connector does
not expose RFC0092 pro-forma verification; that scoped claim is for the CLI
and public library at the documented source, not this MCP binding.

These are stateless companions to the binding's `deal_id` tools, which a server
with stored deals implements; they do not redefine them.

## Running it locally

From a fresh public source checkout, run these commands at the repository root.
Build the local verifier before its connector; an unbuilt workspace must not
fall through to an older registry installation in a parent directory.

```bash
npm ci
npm run build --workspace "@uwmd/verify"
npm run build --workspace "@uwmd/mcp"
node packages/uwmd-mcp/dist/bin.js
```

The root `npm run build` also builds dependencies in order when the whole toolkit
is needed. The server's stdout is the MCP protocol stream, not an interactive
prompt; use an MCP client over stdio.

Inspect the particular check you need. A ready screening record can still have
unverifiable claims. Use diagnostic codes, paths and actions even if messages
are absent.

The server speaks MCP over stdio. A client configuration, after launch:

```json
{ "mcpServers": { "uwmd": { "command": "npx", "args": ["-y", "@uwmd/mcp"] } } }
```

## Launch-day listing (owner)

1. Remove `"private": true`, and publish `@uwmd/mcp` with the lockstep 5.0.0
   release. Set `version` in `package.json`, `server.json` (both places) and
   `src/version.ts`; a test holds them equal.
2. Choose the registry namespace. `org.uwmd/uwmd` (as in `server.json` and
   `mcpName`) needs DNS verification of uwmd.org; `io.github.uwmd-osp/uwmd` needs
   only GitHub sign-in. Change both fields together.
3. Check `server.json` against the registry's current schema, then publish it
   with the registry's `mcp-publisher` tool.
