#!/usr/bin/env node
/**
 * Dev smoke: verify desktop crash-reporting wiring without launching Electron.
 *
 * Run from repo root:
 *   node apps/desktop/scripts/smoke-desktop-crash-reporting.mjs
 *
 * With a real DSN (optional — sends one test error to Sentry):
 *   JOVIE_DESKTOP_SENTRY_DSN='https://key@oXXX.ingest.sentry.io/PROJECT' \
 *     node apps/desktop/scripts/smoke-desktop-crash-reporting.mjs --send
 */

import assert from 'node:assert/strict';
import { createHash, randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const desktopRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

function buildSentryMinidumpSubmitUrl(dsn) {
  const url = new URL(dsn);
  const projectId = url.pathname.replace(/^\//, '');
  return `https://${url.host}/api/${projectId}/minidump/?sentry_key=${url.username}`;
}

function buildSentryStoreUrl(dsn) {
  const url = new URL(dsn);
  const projectId = url.pathname.replace(/^\//, '');
  return `https://${url.host}/api/${projectId}/store/?sentry_key=${url.username}&sentry_version=7`;
}

const mainSource = await readFile(join(desktopRoot, 'src/main.ts'), 'utf8');
const writeEnvSource = await readFile(
  join(desktopRoot, 'scripts/write-env.mjs'),
  'utf8'
);
const releaseWorkflow = await readFile(
  join(desktopRoot, '../../.github/workflows/desktop-release.yml'),
  'utf8'
);

assert.match(
  mainSource,
  /startDesktopCrashReporter\(desktopCrashReportingContext\)/
);
const startIndex = mainSource.indexOf(
  'startDesktopCrashReporter(desktopCrashReportingContext)'
);
const whenReadyIndex = mainSource.indexOf('app.whenReady()');
assert.ok(
  startIndex > 0 && whenReadyIndex > startIndex,
  'crashReporter must start before app.whenReady()'
);
const reportingSource = await readFile(
  join(desktopRoot, 'src/desktop-crash-reporting.ts'),
  'utf8'
);
assert.match(mainSource, /installDesktopCrashReportingHandlers\(/);
assert.match(mainSource, /from '\.\/sentry-dsn\.generated'/);
assert.match(reportingSource, /app\.on\('render-process-gone'/);
assert.doesNotMatch(
  mainSource,
  /if \(APP_ENV !== 'production'\)[\s\S]{0,120}?startDesktopCrashReporter/
);
assert.match(writeEnvSource, /sentry-dsn\.generated\.ts/);
assert.match(
  writeEnvSource,
  /JOVIE_DESKTOP_SENTRY_DSN is required for staging and production/
);
assert.match(
  releaseWorkflow,
  /JOVIE_DESKTOP_SENTRY_DSN: \$\{\{ vars\.JOVIE_DESKTOP_SENTRY_DSN \}\}/
);

const dsn =
  process.env.JOVIE_DESKTOP_SENTRY_DSN?.trim() ||
  'https://smoke@o000.ingest.sentry.io/1';
const minidump = buildSentryMinidumpSubmitUrl(dsn);
const store = buildSentryStoreUrl(dsn);
assert.ok(minidump.includes('/minidump/'));
assert.ok(store.includes('/store/'));

if (process.argv.includes('--send')) {
  assert.ok(
    process.env.JOVIE_DESKTOP_SENTRY_DSN,
    'Set JOVIE_DESKTOP_SENTRY_DSN to send a live smoke event.'
  );
  const eventId = createHash('md5').update(randomBytes(16)).digest('hex');
  const response = await fetch(store, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      'X-Sentry-Auth': `Sentry sentry_version=7, sentry_client=jovie-desktop-smoke/1.0, sentry_key=${
        new URL(dsn).username
      }`,
    },
    body: JSON.stringify({
      event_id: eventId,
      timestamp: new Date().toISOString(),
      platform: 'node',
      level: 'error',
      logger: 'jovie-desktop',
      environment: 'local',
      release: 'smoke',
      message: { formatted: 'jovie-desktop crash reporting smoke' },
      tags: { 'desktop.source': 'smoke-desktop-crash-reporting' },
    }),
  });
  assert.ok(response.ok, `Sentry store returned ${response.status}`);
  console.log('[smoke] Sent one test event to Sentry store ingest.');
} else {
  console.log('[smoke] Static wiring OK (minidump + store URLs derived).');
  console.log(
    '[smoke] Pass --send with JOVIE_DESKTOP_SENTRY_DSN to post a live event.'
  );
}
