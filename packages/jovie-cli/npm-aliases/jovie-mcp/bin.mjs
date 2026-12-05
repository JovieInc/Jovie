#!/usr/bin/env node
// Thin alias for @jovie/cli: runs the Jovie MCP server (jovie mcp) in this process.
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

let cli;
try {
  const entry = fileURLToPath(import.meta.resolve('@jovie/cli'));
  cli = join(dirname(entry), 'cli.js');
} catch (error) {
  console.error(
    `jovie-mcp: could not find @jovie/cli (${error.message}). Install it with: npm install -g @jovie/cli`
  );
  process.exit(1);
}
process.argv.splice(1, 1, cli, 'mcp');
await import(pathToFileURL(cli).href);
