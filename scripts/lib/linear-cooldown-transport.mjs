import {
  COOLDOWN_FLOOR_MS,
  COOLDOWN_JITTER,
  canonicalCooldownRoot,
  credentialBackoff,
  legacyCooldownRoots,
} from './linear-cooldown.mjs';

export function isRateLimitedBody(status, data) {
  if (status === 429) return true;
  if (status !== 400 && status !== 200) return false;
  const errors = Array.isArray(data?.errors) ? data.errors : [];
  return (
    String(data?.code ?? '').toUpperCase() === 'RATELIMITED' ||
    errors.some(
      error =>
        String(error?.extensions?.code ?? '').toUpperCase() === 'RATELIMITED' ||
        error?.extensions?.statusCode === 429
    )
  );
}

function headerGet(headers, name) {
  if (!headers) return undefined;
  if (typeof headers.get === 'function') return headers.get(name);
  return headers[name] ?? headers[name.toLowerCase()];
}

export function laneDeadlineMs(
  headers,
  nowMs = Date.now(),
  random = Math.random
) {
  const spread = Math.floor(COOLDOWN_FLOOR_MS * COOLDOWN_JITTER * random());
  let resetAt = nowMs + COOLDOWN_FLOOR_MS + spread;
  const retry = headerGet(headers, 'retry-after');
  if (typeof retry === 'string' && /^\d+(\.\d+)?$/.test(retry.trim())) {
    const hinted = nowMs + Number(retry) * 1000;
    if (hinted > resetAt) resetAt = hinted;
  }
  for (const name of [
    'x-ratelimit-requests-reset',
    'x-ratelimit-complexity-reset',
  ]) {
    const value = Number(headerGet(headers, name));
    if (!Number.isFinite(value) || value <= 0) continue;
    const epochMs = value < 1e11 ? value * 1000 : value;
    if (epochMs > resetAt) resetAt = epochMs;
  }
  return Math.ceil(resetAt);
}

export async function activeResetAt(key, now = Date.now(), env = process.env) {
  const root = canonicalCooldownRoot(env);
  const store = credentialBackoff(key, root, {
    legacyRoots: legacyCooldownRoots(root, env),
    strict: false,
  });
  const resetAt = await store.read(now);
  return resetAt > now ? resetAt : null;
}

export async function publishLaneCooldown(
  key,
  headers,
  nowMs = Date.now(),
  random = Math.random,
  env = process.env
) {
  const requested = laneDeadlineMs(headers, nowMs, random);
  const root = canonicalCooldownRoot(env);
  const store = credentialBackoff(key, root, {
    legacyRoots: legacyCooldownRoots(root, env),
    strict: false,
  });
  const resetAt = Math.max(requested, await store.read(nowMs));
  await store.publish(resetAt);
  return resetAt;
}
