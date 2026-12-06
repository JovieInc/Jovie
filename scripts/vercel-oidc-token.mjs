#!/usr/bin/env node
/**
 * Writes a short-lived Vercel OIDC token to the step's GITHUB_OUTPUT as
 * `token`, masked, so an AI Gateway call needs no gateway API key. Same pull
 * as Warden (scripts/hooks/warden-credentials.mjs): the job's existing
 * VERCEL_TOKEN asks the Vercel CLI, pinned to the repo's version, for the
 * development env; the pulled file is deleted at once and only the token is
 * kept. An empty `token` (no Vercel token, a failed pull) makes callers fail
 * closed; this script itself never fails the job.
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import {
  VERCEL_PROJECT_ID,
  VERCEL_TEAM_ID,
} from './hooks/warden-credentials.mjs';

const VERCEL_CLI = 'vercel@56.3.2';
const output = process.env.GITHUB_OUTPUT;
const emit = token => {
  if (output) appendFileSync(output, `token=${token}\n`);
};

function pull() {
  if (!process.env.VERCEL_TOKEN) return { reason: 'VERCEL_TOKEN is not set' };
  const dir = mkdtempSync(join(tmpdir(), 'vercel-oidc-'));
  try {
    const file = join(dir, 'pull.env');
    const result = spawnSync(
      'npx',
      [
        '--yes',
        VERCEL_CLI,
        'env',
        'pull',
        file,
        '--yes',
        '--environment=development',
      ],
      {
        env: {
          ...process.env,
          VERCEL_ORG_ID: VERCEL_TEAM_ID,
          VERCEL_PROJECT_ID,
        },
        encoding: 'utf8',
        timeout: 120_000,
      }
    );
    if (result.status !== 0)
      return {
        reason: `vercel env pull exited ${result.status}: ${String(
          result.stderr ?? ''
        )
          .trim()
          .split('\n')
          .slice(-2)
          .join(' ')}`,
      };
    const line = readFileSync(file, 'utf8')
      .split(/\r?\n/)
      .find(entry => entry.startsWith('VERCEL_OIDC_TOKEN='));
    const token = line
      ?.slice('VERCEL_OIDC_TOKEN='.length)
      .replace(/^"(.*)"$/, '$1');
    return token
      ? { token }
      : { reason: 'the pull returned no VERCEL_OIDC_TOKEN' };
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
}

const { token, reason } = pull();
if (token) {
  process.stdout.write(`::add-mask::${token}\n`);
  emit(token);
} else {
  process.stdout.write(`::warning::No AI Gateway OIDC token: ${reason}\n`);
  emit('');
}
