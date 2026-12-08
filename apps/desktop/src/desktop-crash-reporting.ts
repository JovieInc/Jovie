import type { App, WebContents } from 'electron';
import { BrowserWindow, crashReporter } from 'electron';
import {
  appendDesktopCrashLedgerEntry,
  classifyChildProcessGoneLedgerKind,
  classifyRendererProcessGoneLedgerKind,
  type DesktopCrashLedgerKind,
} from './desktop-crash-ledger';
import {
  buildSentryMinidumpSubmitUrl,
  buildSentryStoreUrl,
  parseSentryDsn,
} from './desktop-sentry-dsn';
import type { FetchLike } from './desktop-sentry-ingest';
import { reportDesktopErrorToSentry } from './desktop-sentry-ingest';

export interface DesktopCrashReportingContext {
  readonly dsn: string | null;
  readonly appEnv: string;
  readonly getRelease: () => string;
  readonly fetchImpl?: FetchLike;
}

let crashReportingStarted = false;

export function startDesktopCrashReporter(
  context: DesktopCrashReportingContext
): boolean {
  if (crashReportingStarted) return true;
  if (!context.dsn) return false;
  const submitURL = buildSentryMinidumpSubmitUrl(context.dsn);
  if (!submitURL || !parseSentryDsn(context.dsn)) return false;
  crashReporter.start({
    companyName: 'Jovie Technology Inc.',
    productName: 'Jovie Desktop',
    submitURL,
    uploadToServer: true,
  });
  crashReportingStarted = true;
  return true;
}

function ledgerBase(context: DesktopCrashReportingContext) {
  return {
    appEnv: context.appEnv,
    release: context.getRelease(),
  };
}

function writeLedger(
  context: DesktopCrashReportingContext,
  input: {
    readonly kind: DesktopCrashLedgerKind;
    readonly source: string;
    readonly reason?: string;
    readonly exitCode?: number;
    readonly detail?: string;
  }
): void {
  try {
    appendDesktopCrashLedgerEntry({
      ...ledgerBase(context),
      at: new Date().toISOString(),
      kind: input.kind,
      source: input.source,
      reason: input.reason,
      exitCode: input.exitCode,
      detail: input.detail,
    });
  } catch (error) {
    console.error('[Jovie Desktop] Failed to append crash ledger', {
      reason: error instanceof Error ? error.message : String(error),
    });
  }
}

function reportSentry(
  context: DesktopCrashReportingContext,
  input: {
    readonly source: string;
    readonly level: 'error' | 'fatal';
    readonly message: string;
    readonly reason?: string;
    readonly exitCode?: number;
    readonly detail?: string;
  }
): void {
  if (!context.dsn) return;
  const storeUrl = buildSentryStoreUrl(context.dsn);
  if (!storeUrl) return;
  void reportDesktopErrorToSentry({
    storeUrl,
    environment: context.appEnv,
    release: context.getRelease(),
    platform: 'node',
    level: input.level,
    message: input.message,
    tags: {
      'desktop.shell': 'electron',
      'desktop.source': input.source,
    },
    extra: {
      reason: input.reason,
      exitCode: input.exitCode,
      detail: input.detail,
    },
    fetchImpl: context.fetchImpl,
  });
}

export function installDesktopCrashReportingHandlers(input: {
  readonly context: DesktopCrashReportingContext;
  readonly app: App;
  readonly summarizeUnhandledRejection: (reason: unknown) => string;
}): void {
  const { context, app, summarizeUnhandledRejection } = input;

  process.prependListener('uncaughtException', error => {
    const detail =
      error instanceof Error
        ? `${error.name}: ${error.message}`
        : String(error);
    writeLedger(context, {
      kind: 'crash',
      source: 'uncaughtException',
      detail,
    });
    reportSentry(context, {
      source: 'uncaughtException',
      level: 'fatal',
      message: detail,
      detail,
    });
  });

  process.prependListener('unhandledRejection', reason => {
    const detail = summarizeUnhandledRejection(reason);
    writeLedger(context, {
      kind: 'crash',
      source: 'unhandledRejection',
      detail,
    });
    reportSentry(context, {
      source: 'unhandledRejection',
      level: 'error',
      message: detail,
      detail,
    });
  });

  app.on('render-process-gone', (_event, webContents, details) => {
    handleRenderProcessGone(context, webContents, details);
  });

  app.on('child-process-gone', (_event, details) => {
    const kind = classifyChildProcessGoneLedgerKind(details.reason);
    const detail = `type=${details.type} name=${details.name ?? ''}`.trim();
    writeLedger(context, {
      kind,
      source: 'child-process-gone',
      reason: details.reason,
      exitCode: details.exitCode,
      detail,
    });
    reportSentry(context, {
      source: 'child-process-gone',
      level: kind === 'kill' ? 'error' : 'fatal',
      message: `Child process gone (${details.reason})`,
      reason: details.reason,
      exitCode: details.exitCode,
      detail,
    });
  });

  app.on('will-quit', () => {
    writeLedger(context, {
      kind: 'quit',
      source: 'will-quit',
    });
  });
}

export function handleRenderProcessGone(
  context: DesktopCrashReportingContext,
  webContents: WebContents,
  details: { reason: string; exitCode: number }
): void {
  const kind = classifyRendererProcessGoneLedgerKind(details.reason);
  let url = '';
  try {
    url = webContents.getURL().split('?')[0] ?? '';
  } catch {
    url = '';
  }
  const windowLabel = describeWebContents(webContents);
  const detail = [windowLabel, url].filter(Boolean).join(' ');
  writeLedger(context, {
    kind,
    source: 'render-process-gone',
    reason: details.reason,
    exitCode: details.exitCode,
    detail: detail || undefined,
  });
  reportSentry(context, {
    source: 'render-process-gone',
    level: kind === 'kill' ? 'error' : 'fatal',
    message: `Renderer process gone (${details.reason})`,
    reason: details.reason,
    exitCode: details.exitCode,
    detail: detail || undefined,
  });
}

function describeWebContents(webContents: WebContents): string {
  const win = BrowserWindow.fromWebContents(webContents);
  if (!win || win.isDestroyed()) return 'detached-renderer';
  if (win.isFocused()) return 'focused-window';
  return 'background-window';
}
