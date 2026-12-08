export interface ParsedSentryDsn {
  readonly publicKey: string;
  readonly host: string;
  readonly projectId: string;
}

/**
 * DSN format: https://<public_key>@<host>/<project_id>
 * Same shape as web CSP reporting (`apps/web/lib/security/csp-reporting.ts`).
 */
export function parseSentryDsn(dsn: string): ParsedSentryDsn | null {
  try {
    const url = new URL(dsn);
    const publicKey = url.username;
    const host = url.host;
    const projectId = url.pathname.replace(/^\//, '');
    if (!publicKey || !host || !projectId) return null;
    return { publicKey, host, projectId };
  } catch {
    return null;
  }
}

export function buildSentryMinidumpSubmitUrl(dsn: string): string | null {
  const parsed = parseSentryDsn(dsn);
  if (!parsed) return null;
  const { publicKey, host, projectId } = parsed;
  return `https://${host}/api/${projectId}/minidump/?sentry_key=${publicKey}`;
}

export function buildSentryStoreUrl(dsn: string): string | null {
  const parsed = parseSentryDsn(dsn);
  if (!parsed) return null;
  const { publicKey, host, projectId } = parsed;
  return `https://${host}/api/${projectId}/store/?sentry_key=${publicKey}&sentry_version=7`;
}
