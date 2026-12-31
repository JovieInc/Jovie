/**
 * External dead-man for the factory heartbeat.
 *
 * GitHub-hosted Automation Liveness reads the public lanes status gist. Gem
 * cannot hide its own silence: a missing, unreadable, or stale `at` fails
 * closed. No GitHub API call and no new clock.
 */

export const FACTORY_HEARTBEAT_URL =
  'https://gist.githubusercontent.com/itstimwhite/07ec460956451da7632fe852934f21c5/raw/lanes-status.json';
export const FACTORY_HEARTBEAT_MAX_SILENCE_MS = 30 * 60 * 1000;
export const FACTORY_HEARTBEAT_SCHEMA = 'symphony-lanes-status/v1';

/**
 * @param {string} body
 * @param {number} nowMs
 * @param {number} [maxSilenceMs]
 */
export function evaluateFactoryHeartbeat(
  body,
  nowMs,
  maxSilenceMs = FACTORY_HEARTBEAT_MAX_SILENCE_MS
) {
  let parsed;
  try {
    parsed = JSON.parse(body);
  } catch {
    return { ok: false, reason: 'heartbeat-unreadable' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed))
    return { ok: false, reason: 'heartbeat-unreadable' };
  if (parsed.schema !== FACTORY_HEARTBEAT_SCHEMA)
    return { ok: false, reason: 'heartbeat-schema' };
  const at = typeof parsed.at === 'string' ? Date.parse(parsed.at) : Number.NaN;
  if (!Number.isFinite(at))
    return { ok: false, reason: 'heartbeat-missing-at' };
  const ageMs = nowMs - at;
  if (ageMs < 0) return { ok: false, reason: 'heartbeat-from-future' };
  if (ageMs > maxSilenceMs)
    return {
      ok: false,
      reason: 'heartbeat-stale',
      ageMs,
      at: parsed.at,
    };
  return { ok: true, ageMs, at: parsed.at };
}

/**
 * @param {{
 *   fetchImpl?: typeof fetch,
 *   now?: () => number,
 *   url?: string,
 *   maxSilenceMs?: number,
 * }} [options]
 */
export async function checkFactoryHeartbeat(options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => Date.now());
  const url = options.url ?? FACTORY_HEARTBEAT_URL;
  let response;
  try {
    response = await fetchImpl(url);
  } catch {
    return { ok: false, reason: 'heartbeat-unreachable' };
  }
  if (!response.ok)
    return { ok: false, reason: `heartbeat-http-${response.status}` };
  const body = await response.text();
  return evaluateFactoryHeartbeat(body, now(), options.maxSilenceMs);
}
