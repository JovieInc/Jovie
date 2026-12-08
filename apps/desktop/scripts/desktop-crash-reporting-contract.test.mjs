import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import { assertValidSentryDsn, resolveDesktopSentryDsn } from './write-env.mjs';

const desktopRoot = dirname(dirname(fileURLToPath(import.meta.url)));
const execFileAsync = promisify(execFile);

test('desktop crash reporting starts early and keeps sentry + ledger wiring', async () => {
  const mainSource = await readFile(join(desktopRoot, 'src/main.ts'), 'utf8');
  const reportingSource = await readFile(
    join(desktopRoot, 'src/desktop-crash-reporting.ts'),
    'utf8'
  );
  const writeEnvSource = await readFile(
    join(desktopRoot, 'scripts/write-env.mjs'),
    'utf8'
  );
  const releaseWorkflow = await readFile(
    join(desktopRoot, '../../.github/workflows/desktop-release.yml'),
    'utf8'
  );

  const startIndex = mainSource.indexOf(
    'startDesktopCrashReporter(desktopCrashReportingContext)'
  );
  const whenReadyIndex = mainSource.indexOf('app.whenReady()');
  const userDataIndex = mainSource.indexOf(
    '// Separate userData for non-production shells'
  );
  assert.ok(startIndex > 0, 'main must start crash reporting');
  assert.ok(
    startIndex < whenReadyIndex,
    'crashReporter must start before whenReady'
  );
  assert.ok(
    startIndex < userDataIndex,
    'crashReporter must start before other main bootstrap'
  );
  assert.match(mainSource, /JOVIE_DESKTOP_SENTRY_DSN/);
  assert.match(mainSource, /installDesktopCrashReportingHandlers\(/);
  assert.doesNotMatch(
    mainSource,
    /APP_ENV === 'production'[\s\S]{0,80}?startDesktopCrashReporter/
  );
  assert.doesNotMatch(
    mainSource,
    /APP_ENV === 'staging'[\s\S]{0,80}?startDesktopCrashReporter/
  );
  assert.match(reportingSource, /crashReporter\.start\(/);
  assert.match(reportingSource, /buildSentryMinidumpSubmitUrl/);
  assert.match(reportingSource, /uncaughtException/);
  assert.match(reportingSource, /unhandledRejection/);
  assert.match(reportingSource, /render-process-gone/);
  assert.match(reportingSource, /child-process-gone/);
  assert.match(reportingSource, /will-quit/);
  assert.match(reportingSource, /appendDesktopCrashLedgerEntry/);
  assert.match(writeEnvSource, /sentry-dsn\.generated\.ts/);
  assert.match(
    writeEnvSource,
    /JOVIE_DESKTOP_SENTRY_DSN is required for staging and production/
  );
  assert.match(
    releaseWorkflow,
    /JOVIE_DESKTOP_SENTRY_DSN: \$\{\{ vars\.JOVIE_DESKTOP_SENTRY_DSN \}\}/
  );

  assert.equal(
    resolveDesktopSentryDsn('local', { JOVIE_DESKTOP_SENTRY_DSN: '' }),
    null
  );
  assert.equal(
    resolveDesktopSentryDsn('production', { JOVIE_DESKTOP_SENTRY_DSN: '' }),
    null
  );
  assert.throws(
    () =>
      resolveDesktopSentryDsn(
        'production',
        { JOVIE_DESKTOP_SENTRY_DSN: '' },
        { requireForRelease: true }
      ),
    /required for staging and production/
  );
  const dsn = 'https://public@o1.ingest.sentry.io/99';
  assert.equal(
    resolveDesktopSentryDsn('staging', { JOVIE_DESKTOP_SENTRY_DSN: dsn }),
    dsn
  );
  assert.throws(
    () => assertValidSentryDsn('not-a-dsn'),
    /not a valid Sentry DSN/
  );

  await assert.rejects(
    () =>
      execFileAsync(
        process.execPath,
        [join(desktopRoot, 'scripts/write-env.mjs'), '--require-provenance'],
        {
          cwd: desktopRoot,
          env: {
            ELECTRON_ENV: 'production',
            JOVIE_DESKTOP_SOURCE_REVISION: 'c'.repeat(40),
            JOVIE_DESKTOP_SENTRY_DSN: '',
            JOVIE_DESKTOP_DISABLE_GIT: '1',
          },
        }
      ),
    error => {
      assert.match(
        String(error?.stderr ?? error?.message ?? error),
        /JOVIE_DESKTOP_SENTRY_DSN/
      );
      return true;
    }
  );
});
