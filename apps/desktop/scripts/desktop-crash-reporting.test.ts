import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { expect, test } from 'vitest';
import {
  appendDesktopCrashLedgerEntry,
  classifyChildProcessGoneLedgerKind,
  classifyRendererProcessGoneLedgerKind,
  resolveDesktopCrashLedgerPath,
} from '../src/desktop-crash-ledger.ts';
import {
  buildSentryMinidumpSubmitUrl,
  buildSentryStoreUrl,
  parseSentryDsn,
} from '../src/desktop-sentry-dsn.ts';
import { reportDesktopErrorToSentry } from '../src/desktop-sentry-ingest.ts';

const TEST_DSN = 'https://public@o123.ingest.us.sentry.io/456789';

test('parses the jovie-desktop DSN shape into minidump and store endpoints', () => {
  expect(parseSentryDsn(TEST_DSN)).toEqual({
    publicKey: 'public',
    host: 'o123.ingest.us.sentry.io',
    projectId: '456789',
  });
  expect(buildSentryMinidumpSubmitUrl(TEST_DSN)).toBe(
    'https://o123.ingest.us.sentry.io/api/456789/minidump/?sentry_key=public'
  );
  expect(buildSentryStoreUrl(TEST_DSN)).toBe(
    'https://o123.ingest.us.sentry.io/api/456789/store/?sentry_key=public&sentry_version=7'
  );
});

test('ledger entries append as jsonl under ~/Library/Logs/Jovie', () => {
  const writes: string[] = [];
  const dirs: string[] = [];
  const ledgerRoot = mkdtempSync(join(tmpdir(), 'jovie-crash-ledger-'));
  const ledgerPath = join(
    ledgerRoot,
    'Library',
    'Logs',
    'Jovie',
    'crash-ledger.jsonl'
  );
  appendDesktopCrashLedgerEntry(
    {
      kind: 'quit',
      at: '2026-12-08T01:00:00.000Z',
      appEnv: 'production',
      release: '1.0.0',
      source: 'will-quit',
    },
    {
      ledgerPath,
      mkdirSync: path => {
        dirs.push(path);
      },
      appendFileSync: (_path, line) => {
        writes.push(String(line));
      },
    }
  );
  expect(dirs).toEqual([join(ledgerRoot, 'Library', 'Logs', 'Jovie')]);
  expect(writes).toEqual([
    '{"kind":"quit","at":"2026-12-08T01:00:00.000Z","appEnv":"production","release":"1.0.0","source":"will-quit"}\n',
  ]);
  const fakeHome = join(ledgerRoot, 'home');
  expect(resolveDesktopCrashLedgerPath(() => fakeHome)).toBe(
    join(fakeHome, 'Library', 'Logs', 'Jovie', 'crash-ledger.jsonl')
  );
});

test('renderer and child process reasons map to crash vs kill', () => {
  expect(classifyRendererProcessGoneLedgerKind('crashed')).toBe('crash');
  expect(classifyRendererProcessGoneLedgerKind('killed')).toBe('kill');
  expect(classifyChildProcessGoneLedgerKind('crashed')).toBe('crash');
  expect(classifyChildProcessGoneLedgerKind('killed')).toBe('kill');
});

test('store ingest posts a sentry envelope without extra dependencies', async () => {
  const calls: { url: string; init?: { body?: string } }[] = [];
  await reportDesktopErrorToSentry({
    storeUrl: buildSentryStoreUrl(TEST_DSN)!,
    environment: 'production',
    release: '9.9.9',
    platform: 'node',
    level: 'fatal',
    message: 'Renderer process gone (crashed)',
    tags: { 'desktop.source': 'render-process-gone' },
    fetchImpl: async (url, init) => {
      calls.push({ url, init });
      return { ok: true, status: 200 };
    },
  });
  expect(calls).toHaveLength(1);
  expect(calls[0]?.url).toContain('/store/?');
  const body = JSON.parse(calls[0]?.init?.body ?? '{}');
  expect(body.environment).toBe('production');
  expect(body.message.formatted).toContain('Renderer');
});
