#!/usr/bin/env node
import { pathToFileURL } from 'node:url';
import { checkFactoryHeartbeat } from './lib/factory-heartbeat-deadman.mjs';

export async function main(options = {}) {
  const result = await checkFactoryHeartbeat(options);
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
