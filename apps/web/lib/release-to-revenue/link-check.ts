import 'server-only';

import { publicEnv } from '@/lib/env-public';
import { serverFetch } from '@/lib/http/server-fetch';
import { isPrivateHostname } from '@/lib/ingestion/avatar/network-safety';
import { isSafeExternalHttpsUrl } from '@/lib/ingestion/flows/avatar-hosting';
import { logger } from '@/lib/utils/logger';

const LINK_CHECK_TIMEOUT_MS = 5_000;
const LINK_CHECK_MAX_REDIRECTS = 3;

/** Refusals that describe our request, not the page a fan would open. */
const INCONCLUSIVE_CLIENT_STATUSES = new Set([401, 403, 408, 425, 429]);

/**
 * `broken` means the page answered that it is not there. `unknown` means no
 * usable answer came back (timeout, server error, blocked request).
 */
export type LinkCheckResult = 'working' | 'broken' | 'unknown';

async function canFetch(url: URL): Promise<boolean> {
  if (url.username || url.password) return false;
  if (url.origin === new URL(publicEnv.NEXT_PUBLIC_PROFILE_URL).origin) {
    return true;
  }
  return (
    isSafeExternalHttpsUrl(url.toString()) &&
    !(await isPrivateHostname(url.hostname))
  );
}

function classifyStatus(status: number): LinkCheckResult {
  if (status >= 200 && status < 300) return 'working';
  if (
    status >= 400 &&
    status < 500 &&
    !INCONCLUSIVE_CLIENT_STATUSES.has(status)
  ) {
    return 'broken';
  }
  return 'unknown';
}

/** Open a link the way a fan would and report whether a page answers. */
export async function checkLink(rawUrl: string): Promise<LinkCheckResult> {
  if (!URL.canParse(rawUrl)) return 'broken';

  const signal = AbortSignal.timeout(LINK_CHECK_TIMEOUT_MS);
  let url = new URL(rawUrl);

  try {
    for (let hop = 0; hop <= LINK_CHECK_MAX_REDIRECTS; hop++) {
      if (!(await canFetch(url))) return 'unknown';

      const response = await serverFetch(url, {
        context: 'Draft link check',
        timeoutMs: LINK_CHECK_TIMEOUT_MS,
        retry: { maxRetries: 1, baseDelayMs: 250, maxDelayMs: 1_000 },
        redirect: 'manual',
        cache: 'no-store',
        signal,
        headers: { 'user-agent': 'Jovie-LinkCheck/1.0', accept: 'text/html' },
      });
      await response.body?.cancel();

      const location = response.headers.get('location');
      if (response.status < 300 || response.status >= 400 || !location) {
        return classifyStatus(response.status);
      }
      url = new URL(location, url);
    }
  } catch (error) {
    logger.warn('[release-to-revenue] link check got no answer', {
      url: url.toString(),
      error,
    });
  }

  return 'unknown';
}
