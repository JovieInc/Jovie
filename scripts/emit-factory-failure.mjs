#!/usr/bin/env node
/** Emit one jovie.factory-failure/v1 event onto the Linear remediation store (stdin JSON). */
import { readFileSync } from 'node:fs';
import {
  buildFactoryFailure,
  emitFactoryFailure,
  validateFactoryFailure,
} from './lib/factory-failure-event.mjs';

function readEvent() {
  const arg = process.argv[2];
  const raw = arg?.startsWith('{') ? arg : readFileSync(0, 'utf8').trim();
  if (!raw)
    throw new Error('emit-factory-failure: expected JSON on stdin or argv');
  return JSON.parse(raw);
}

const input = readEvent();
const event = input.schema
  ? input
  : buildFactoryFailure({
      source: input.source,
      severity: input.severity ?? 'P1',
      owner: input.owner ?? 'jovie-ci',
      link: input.link,
      firstSeen: input.firstSeen,
      acked: input.acked ?? false,
      fingerprint: input.fingerprint,
      needsTim: input.needsTim ?? false,
      detail: input.detail ?? '',
    });
const errors = validateFactoryFailure(event);
if (errors.length) {
  console.error(errors.join('; '));
  process.exit(2);
}
const result = await emitFactoryFailure(event, { env: process.env });
console.log(JSON.stringify(result));
process.exit(result.ok === false && result.action === 'invalid' ? 2 : 0);
