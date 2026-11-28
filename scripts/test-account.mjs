#!/usr/bin/env node
/**
 * Lease or release a production test account (agents and CI only).
 *
 *   node scripts/test-account.mjs create --owner <agent> --run <run-id>
 *     [--purpose walk|seed] [--ttl-hours 24] [--origin https://jov.ie]
 *   node scripts/test-account.mjs release --lease <lease-id>
 *     [--token <release-token> | TEST_ACCOUNT_RELEASE_TOKEN=...]
 *
 * `create` prints the address to sign up with, the lease id, the expiry and
 * the release token (shown once). `release` moves the expiry to now. Neither
 * deletes: the server's cleanup job removes the account after expiry.
 * Needs CRON_SECRET in the environment.
 */
import { parseArgs } from 'node:util';
import {
  callTestAccountLease,
  leaseRequestBody,
} from './lib/test-account-lease.mjs';

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      origin: { type: 'string', default: 'https://jov.ie' },
      owner: { type: 'string' },
      run: { type: 'string' },
      purpose: { type: 'string' },
      'ttl-hours': { type: 'string' },
      lease: { type: 'string' },
      token: { type: 'string' },
    },
  });
  const action = positionals[0];
  const result = await callTestAccountLease({
    action,
    origin: values.origin,
    secret: process.env.CRON_SECRET,
    body: leaseRequestBody(action, values),
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
