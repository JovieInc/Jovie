import assert from 'node:assert/strict';
import { globSync, readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import test from 'node:test';
import { passage } from '../lib/synthetic-passage.mjs';
import { mintPassageTokenFromSecret } from '../synthetic-passage-mint.mjs';

const root = resolve(import.meta.dirname, '../..');
const privateAuthFormat =
  /\b(?:from|join)\s+["\w.]*ba_verifications\b|\bbaVerifications\b|sign-in-otp-|\$ba\$|jovie\.synthetic-passage\/v\d|jsp1\.\$\{|insert\s+into\s+ba_sessions\b/iu;

test('sign-in harnesses use the shared reader, session and passage formats', () => {
  for (const fixture of [
    'SELECT value FROM ba_verifications',
    'db.select().from(baVerifications)',
    'value.startsWith("$ba$")',
    'return `jsp1.${body}.${sig}`',
    'INSERT INTO ba_sessions',
  ]) {
    assert.match(fixture, privateAuthFormat);
  }
  const violations = [];
  for (const dir of [
    'scripts',
    '.github/scripts',
    'apps/web/scripts',
    'apps/web/tests/e2e',
  ]) {
    for (const path of globSync(`${dir}/**/*.{ts,tsx,js,mjs,cjs,sh}`, {
      cwd: root,
      exclude: [
        '**/node_modules/**',
        '**/*.test.*',
        '**/__tests__/**',
        '**/__snapshots__/**',
      ],
    })) {
      const source = readFileSync(resolve(root, path), 'utf8');
      if (
        privateAuthFormat.test(
          source.replace(/\bDELETE FROM ba_verifications\b/giu, '')
        )
      ) {
        violations.push(path);
      }
    }
  }
  assert.deepEqual(violations, []);
});

test('production captures load the OTP key in the sign-in step', () => {
  for (const [workflow, command] of [
    ['admin-page-shots', 'playwright.admin-page-shots.config.ts'],
    ['chat-media-prod-smoke', 'scripts/golden-path-walk/walk.mjs'],
    ['teleprompter-prod-smoke', 'scripts/golden-path-walk/walk.mjs'],
    [
      'signup-admission-prod-walk',
      'scripts/golden-path-walk/run-signup-admission.mjs',
    ],
    ['postdeploy-probes', 'scripts/invariants/pen-capture-auth.mjs'],
  ]) {
    const source = readFileSync(
      resolve(root, `.github/workflows/${workflow}.yml`),
      'utf8'
    );
    const step = source
      .split(/\n      - /u)
      .find(chunk => chunk.includes(command));
    assert.match(
      step ?? '',
      /--only-secrets=DATABASE_URL,(?:CRON_SECRET,)?BETTER_AUTH_SECRET\s/u,
      workflow
    );
  }
});

test('the CLI mint produces a token accepted by the product verifier', () => {
  const secret = 'synthetic-passage-contract-fixture';
  const token = mintPassageTokenFromSecret(secret);
  assert.equal(
    passage.verifyPassageToken(
      token,
      passage.derivePassageKey(secret),
      'onboarding_chat'
    ).ok,
    true
  );
});
