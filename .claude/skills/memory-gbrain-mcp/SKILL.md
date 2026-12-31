---
name: memory-gbrain-mcp
description: Fleet agent memory through GBrain MCP only. Use when swapping harnesses, when setup-gbrain offers a local brain, or when a host stores memory outside MCP.
---

# memory-gbrain-mcp

Portable contract: builder memory is GBrain MCP, not a harness-local store.

## Use

- Read and write coordination through the `gbrain` MCP server (see `.mcp.json` and `gbrain-mcp`).
- Prefer MCP tools over `gbrain` CLI in agent turns.

## setup-gbrain

`setup-gbrain` installs the CLI and optional local PGLite for a **machine**. It stays.
Do not treat a local brain install as fleet memory for Linear-assigned builder work.

## Do not

- Point a builder at a private per-harness SQLite/PGLite brain as the fleet contract.
- Copy Pen frames, private notes, or chat transcripts into git for “memory.”

Running schedulers and `sync-gbrain` stay. Do not add owned orchestration.