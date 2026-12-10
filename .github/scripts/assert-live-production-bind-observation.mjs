// Reading the live bind: what jov.ie reports as its commitSha, and the pure
// classification of that observation against origin/main.
// Split from assert-live-production-bind.mjs to stay under the size-500 guard.
import {
  exactSha,
  LIVE_BIND_FETCH_TIMEOUT_MS,
} from './assert-live-production-bind-constants.mjs';

export const PRODUCTION_BUILD_INFO_URL = 'https://jov.ie/api/health/build-info';

export const LIVE_BIND_REASONS = Object.freeze({
  liveBoundToMain: 'live_bound_to_main',
  skipSuccessUnbound: 'skip_success_unbound',
  invalidMainSha: 'invalid_main_sha',
  invalidLiveSha: 'invalid_live_sha',
  liveBuildInfoUnreadable: 'live_build_info_unreadable',
});

export function classifyLiveProductionBind({ liveSha, mainSha }) {
  const currentMain = exactSha(mainSha);
  if (!currentMain) {
    return {
      bound: false,
      reason: LIVE_BIND_REASONS.invalidMainSha,
      liveSha: exactSha(liveSha),
      mainSha: typeof mainSha === 'string' ? mainSha : null,
    };
  }

  const live = exactSha(liveSha);
  if (!live) {
    return {
      bound: false,
      reason: LIVE_BIND_REASONS.invalidLiveSha,
      liveSha: typeof liveSha === 'string' ? liveSha : null,
      mainSha: currentMain,
    };
  }

  if (live === currentMain) {
    return {
      bound: true,
      reason: LIVE_BIND_REASONS.liveBoundToMain,
      liveSha: live,
      mainSha: currentMain,
    };
  }

  return {
    bound: false,
    reason: LIVE_BIND_REASONS.skipSuccessUnbound,
    liveSha: live,
    mainSha: currentMain,
  };
}

/**
 * @param {{
 *   fetchImpl?: typeof fetch,
 *   timeoutMs?: number,
 *   url?: string,
 * }} [options]
 */
export async function fetchLiveCommitSha({
  fetchImpl = fetch,
  timeoutMs = LIVE_BIND_FETCH_TIMEOUT_MS,
  url = PRODUCTION_BUILD_INFO_URL,
} = {}) {
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), timeoutMs);

  try {
    const response = await fetchImpl(url, {
      headers: {
        Accept: 'application/json',
        'Cache-Control': 'no-cache, no-store, must-revalidate',
        Pragma: 'no-cache',
      },
      signal: controller.signal,
    });
    if (!response?.ok) {
      throw new Error(
        `Live production build-info failed: HTTP ${response?.status ?? 'unknown'}`
      );
    }
    const payload = await response.json();
    const liveSha = exactSha(payload?.commitSha);
    if (!liveSha) {
      throw new Error('Live production build-info omitted an exact commitSha.');
    }
    return liveSha;
  } catch (error) {
    if (controller.signal.aborted) {
      throw new Error(
        `Live production build-info timed out after ${timeoutMs}ms`
      );
    }
    throw error instanceof Error ? error : new Error(String(error));
  } finally {
    clearTimeout(timeout);
  }
}
