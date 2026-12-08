import { createHash, randomBytes } from 'node:crypto';

export type FetchLike = (
  input: string,
  init?: { method?: string; headers?: Record<string, string>; body?: string }
) => Promise<{ ok: boolean; status: number }>;

export interface DesktopSentryErrorReport {
  readonly storeUrl: string;
  readonly environment: string;
  readonly release: string;
  readonly platform: string;
  readonly level: 'error' | 'fatal';
  readonly message: string;
  readonly tags?: Record<string, string>;
  readonly extra?: Record<string, unknown>;
  readonly fetchImpl?: FetchLike;
}

export function newSentryEventId(): string {
  return createHash('md5').update(randomBytes(16)).digest('hex');
}

export async function reportDesktopErrorToSentry(
  report: DesktopSentryErrorReport
): Promise<void> {
  const fetchImpl = report.fetchImpl ?? globalThis.fetch;
  if (typeof fetchImpl !== 'function') return;
  const eventId = newSentryEventId();
  const body = JSON.stringify({
    event_id: eventId,
    timestamp: new Date().toISOString(),
    platform: report.platform,
    level: report.level,
    logger: 'jovie-desktop',
    environment: report.environment,
    release: report.release,
    message: { formatted: report.message },
    tags: report.tags,
    extra: report.extra,
  });
  try {
    const response = await fetchImpl(report.storeUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'X-Sentry-Auth': buildSentryAuthHeader(report.storeUrl),
      },
      body,
    });
    if (!response.ok) {
      console.error('[Jovie Desktop] Sentry store rejected crash report', {
        status: response.status,
      });
    }
  } catch (error) {
    console.error('[Jovie Desktop] Sentry store request failed', {
      reason: error instanceof Error ? error.message : String(error),
    });
  }
}

function buildSentryAuthHeader(storeUrl: string): string {
  const url = new URL(storeUrl);
  const publicKey = url.searchParams.get('sentry_key') ?? '';
  return `Sentry sentry_version=7, sentry_client=jovie-desktop/1.0, sentry_key=${publicKey}`;
}
