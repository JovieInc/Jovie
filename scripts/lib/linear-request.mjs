import { LINEAR_API_URL, linearAuthorization } from './linear-cooldown.mjs';
import {
  activeResetAt,
  isRateLimitedBody,
  publishLaneCooldown,
} from './linear-cooldown-transport.mjs';

export async function linearRequest({
  key,
  query,
  variables,
  fetchImpl = fetch,
  timeoutMs = 15_000,
  nowMs = Date.now(),
  random = Math.random,
  env = process.env,
  caller = 'linear_request',
}) {
  if (!key) return { ok: false, reason: 'missing_linear_api_key' };
  const { recordLinearUsage } = await import('./linear-usage.mjs');
  const q = String(query ?? '');
  const note = extra => {
    void recordLinearUsage({ key, query: q, caller, env, ...extra });
  };
  const cooling = await activeResetAt(key, nowMs, env);
  if (cooling) {
    note({ attempted: false });
    return {
      ok: false,
      rateLimited: true,
      reason: 'linear_rate_limited',
      resetAt: cooling,
    };
  }
  let response;
  try {
    response = await fetchImpl(LINEAR_API_URL, {
      method: 'POST',
      headers: {
        Authorization: linearAuthorization(key),
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ query, variables }),
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    note({ outcome: 'error', attempted: true });
    return {
      ok: false,
      reason: 'transport',
      error: error instanceof Error ? error.message : String(error),
    };
  }
  const text =
    typeof response?.text === 'function' ? await response.text() : '';
  let data = null;
  try {
    data = text ? JSON.parse(text) : null;
  } catch {
    data = null;
  }
  const status = Number(response?.status ?? 0);
  if (status === 429 || isRateLimitedBody(status, data)) {
    const resetAt = await publishLaneCooldown(
      key,
      response?.headers,
      nowMs,
      random,
      env
    );
    note({
      outcome: 'rate-limited',
      headers: response?.headers,
      attempted: true,
    });
    return {
      ok: false,
      rateLimited: true,
      reason: 'linear_rate_limited',
      resetAt,
      status,
      data,
    };
  }
  const ok = response?.ok !== false && status < 400;
  note({
    outcome: ok ? 'success' : 'error',
    headers: response?.headers,
    attempted: true,
  });
  return { ok, status, data, text };
}
