#!/usr/bin/env node
/**
 * CLI seam for `jovie.factory-failure/v1`. Reads one JSON event on stdin and
 * files or updates the existing Linear remediation. Heartbeat SLA and ratchet
 * workers call this; they do not get a second store.
 *
 *   node scripts/factory-failure-emit.mjs < event.json
 */
import { emitFactoryFailure } from './lib/emit-factory-failure.mjs';

const chunks = [];
for await (const chunk of process.stdin) chunks.push(chunk);
let input;
try {
  input = JSON.parse(Buffer.concat(chunks).toString('utf8') || 'null');
} catch {
  console.error(JSON.stringify({ ok: false, reason: 'invalid_json' }));
  process.exit(1);
}

const result = await emitFactoryFailure(input, {
  apiKey: process.env.LINEAR_API_KEY,
});
console.log(JSON.stringify(result));
if (!result.ok) process.exit(1);
