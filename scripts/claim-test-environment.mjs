#!/usr/bin/env node
import { readFile, stat, writeFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  validateClaimDatabaseBinding,
  validateClaimTestEnvironment,
} from './lib/claim-test-environment.mjs';

const OUTBOUND_KEYS = [
  'RESEND_API_KEY',
  'SLACK_WEBHOOK_URL',
  'TWILIO_AUTH_TOKEN',
  'CLICKSEND_API_KEY',
];

/** Read only runner-owned files. Errors deliberately exclude parser/URL text. */
async function checkEnvironment(env, now, validate, journey = {}) {
  try {
    if (
      !env.CLAIM_CONNECTION_FILE ||
      ((await stat(env.CLAIM_CONNECTION_FILE)).mode & 0o077) !== 0
    ) {
      return {
        ok: false,
        blockers: ['connection_artifact_not_private'],
        genuineSignupProven: false,
      };
    }
    const connection = JSON.parse(
      await readFile(env.CLAIM_CONNECTION_FILE, 'utf8')
    );
    const admission = JSON.parse(
      await readFile(env.CLAIM_ADMISSION_FILE, 'utf8')
    );
    return validate(
      {
        admission,
        connection,
        databaseUrl: env.DATABASE_URL,
        protectedDatabaseUrls: [
          env.PROTECTED_DATABASE_URL,
          env.PROTECTED_FALLBACK_DATABASE_URL,
        ].filter(Boolean),
        expected: {
          sha: env.DOGFOOD_RESOLVED_SHA,
          branchId: env.CLAIM_EXPECTED_BRANCH_ID,
          branchName: env.CLAIM_EXPECTED_BRANCH_NAME,
        },
        ...journey,
      },
      { now }
    );
  } catch {
    return {
      ok: false,
      blockers: ['environment_files_unreadable'],
      genuineSignupProven: false,
    };
  }
}

export function checkClaimTestEnvironment(env, { now = Date.now() } = {}) {
  return checkEnvironment(env, now, validateClaimTestEnvironment, {
    appOrigin: env.CLAIM_APP_ORIGIN,
    authMode: env.CLAIM_AUTH_MODE,
    outboundCredentialNames: OUTBOUND_KEYS.filter(key => Boolean(env[key])),
    stripe: {
      secretKey: env.STRIPE_SECRET_KEY,
      accountId: env.STRIPE_TEST_ACCOUNT_ID,
      priceId: env.STRIPE_PRICE_ARTIST_VISIBILITY_PRO_MONTHLY,
      webhookSecret: env.STRIPE_WEBHOOK_SECRET,
    },
  });
}

export async function checkPrivateFixtureDatabase(env) {
  try {
    const url = new URL(env.DATABASE_URL);
    if (
      url.searchParams.getAll('sslmode').length !== 1 ||
      !['require', 'verify-full'].includes(url.searchParams.get('sslmode')) ||
      [...url.searchParams.keys()].some(
        key => !['sslmode', 'channel_binding'].includes(key)
      )
    )
      throw new Error();
  } catch {
    return {
      ok: false,
      blockers: ['unsupported_connection_parameters'],
      genuineSignupProven: false,
    };
  }
  return checkEnvironment(env, Date.now(), validateClaimDatabaseBinding);
}

async function main() {
  const result = await checkClaimTestEnvironment(process.env);
  const receipt = {
    schema: 'jovie.claim-test-environment/v1',
    checkedAt: new Date().toISOString(),
    candidateSha: /^[a-f0-9]{40}$/.test(process.env.DOGFOOD_RESOLVED_SHA ?? '')
      ? process.env.DOGFOOD_RESOLVED_SHA
      : null,
    ...result,
  };
  if (process.env.CLAIM_ENV_RECEIPT) {
    await writeFile(
      process.env.CLAIM_ENV_RECEIPT,
      `${JSON.stringify(receipt, null, 2)}\n`,
      { mode: 0o600 }
    );
  }
  console.log(JSON.stringify(receipt));
  process.exitCode = result.ok ? 0 : 1;
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main().catch(() => {
    process.exitCode = 1;
  });
}
