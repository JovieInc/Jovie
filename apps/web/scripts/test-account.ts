#!/usr/bin/env tsx
/**
 * Lease or release a production test account (agents and CI only).
 * Run from repo root:
 *
 *   pnpm --filter @jovie/web exec tsx scripts/test-account.ts create
 *     --owner <agent> --run <run-id> [--purpose walk|seed] [--ttl-hours 24]
 *     [--inbox] [--origin https://jov.ie]
 *   pnpm --filter @jovie/web exec tsx scripts/test-account.ts release
 *     --lease <lease-id> [--token <release-token>]
 *
 * `create` prints the address to sign up with, the lease id, the expiry and
 * the release token (`--inbox` leases an address on the canary inbox, which
 * really receives email; the token is shown once; TEST_ACCOUNT_RELEASE_TOKEN can carry it to
 * `release`). `release` moves the expiry to now. Neither deletes: the
 * server's cleanup job removes the account after expiry. Needs CRON_SECRET.
 */
import { parseArgs } from 'node:util';
import {
  callTestAccountLease,
  leaseRequestBody,
} from '@/lib/accounts/test-account-lease-client';

async function main() {
  const { values, positionals } = parseArgs({
    allowPositionals: true,
    options: {
      origin: { type: 'string', default: 'https://jov.ie' },
      owner: { type: 'string' },
      run: { type: 'string' },
      purpose: { type: 'string' },
      'ttl-hours': { type: 'string' },
      inbox: { type: 'boolean' },
      lease: { type: 'string' },
      token: { type: 'string' },
    },
  });
  const action = positionals[0] ?? '';
  const result = await callTestAccountLease({
    action,
    origin: values.origin ?? 'https://jov.ie',
    secret: process.env.CRON_SECRET,
    body: leaseRequestBody(
      action,
      values,
      process.env.TEST_ACCOUNT_RELEASE_TOKEN
    ),
  });
  process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
}

main().catch(error => {
  console.error(error instanceof Error ? error.message : error);
  process.exit(1);
});
