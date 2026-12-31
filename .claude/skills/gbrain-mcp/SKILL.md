---
name: gbrain-mcp
description: Use GBrain only through MCP for agent memory. Use when gbrain tools fail, when swapping harnesses, or when Capy Private threads block Local Read and Statsig.
---

# gbrain-mcp

Fleet memory is GBrain MCP. Repo wiring lives in `.mcp.json` (`gbrain` server) plus
`GBRAIN_MCP_URL` and `GBRAIN_MCP_TOKEN` in the host environment.

## Happy path

1. Load the `gbrain` MCP namespace and call its tools for search, get, and put.
2. Do not install a per-harness local brain as a substitute for MCP during builder work.

## When MCP is unavailable

1. Record `gbrain-unavailable` in the PR or thread (no secret values).
2. Continue with Linear issue text and repo source. Do not block a harness swap on a local CLI.
3. Do not treat `setup-gbrain` as memory for a Linear or captain thread unless Tim explicitly asked for a host install.

## Capy Private threads

On private Capy threads, GBrain Local Read and Statsig do not reach Linear or captain threads.
Do not depend on those connectors until Tim turns off Private threads in Capy Settings.

## Out of scope

Do not add a dispatcher, queue, or controller.