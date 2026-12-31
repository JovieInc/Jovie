#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { checkFactoryHeartbeat } from './lib/factory-heartbeat-deadman.mjs';
import { startFleetRun } from './lib/fleet-ledger-client.mjs';

const LEDGER_AGENT = 'github:jovie:factory-heartbeat-deadman';

function ledgerRequired(env = process.env) {
  return Boolean(env.GITHUB_ACTIONS || env.FLEET_LEDGER_TOKEN);
}

export async function main(options = {}) {
  const env = options.env ?? process.env;
  const result = await checkFactoryHeartbeat(options);
  if (ledgerRequired(env)) {
    const runKey = `${LEDGER_AGENT}:${env.GITHUB_RUN_ID ?? 'local'}`;
    const run = await startFleetRun({
      agent: LEDGER_AGENT,
      idempotencyKey: runKey,
      runKey,
      triggerKind: 'automation-liveness',
      deadlineMs: 5 * 60 * 1000,
    });
    await run.finish(result.ok ? 'succeeded' : 'failed', {
      error: result.ok ? undefined : result.reason,
    });
  }
  const line = result.ok
    ? `factory heartbeat fresh at ${result.at}`
    : `factory heartbeat dead-man: ${result.reason}`;
  if (result.ok) console.log(line);
  else console.error(line);
  return result.ok ? 0 : 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = await main();
}
