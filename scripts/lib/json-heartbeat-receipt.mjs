import { readPath } from './automation-registry.mjs';
import { readJson } from './github-json-read.mjs';

/** Preserve producer status before checking its last successful timestamp.
 * Optional reasonPath carries a bounded public diagnostic code, never a body. */
export function projectJsonHeartbeat(receipt, read) {
  if (!read.ok) return { ok: false, reason: `json-${read.reason}` };
  const code = receipt.reasonPath && readPath(read.body, receipt.reasonPath);
  const detail =
    typeof code === 'string' && /^[a-z0-9][a-z0-9:_.+-]{0,159}$/u.test(code)
      ? `; ${code}`
      : '';
  const noProof = reason => ({
    ok: true,
    lastProofAt: null,
    reason: `${reason}${detail}`,
  });
  if (receipt.okPath) {
    const status = readPath(read.body, receipt.okPath);
    if (status === undefined || status === null)
      return noProof(`heartbeat-source-missing:${receipt.okPath}`);
    if (!(receipt.okValues ?? ['verified', 'ok', true]).includes(status))
      return noProof(`heartbeat-not-ok:${receipt.okPath}=${String(status)}`);
  }
  const value = readPath(read.body, receipt.path);
  if (value === undefined || value === null)
    return noProof(`heartbeat-source-missing:${receipt.path}`);
  return { ok: true, lastProofAt: value, url: receipt.url };
}

/** Hosted dead-man for the public lanes gist. Unavailable view still carries `at`. */

export const FACTORY_HEARTBEAT_URL =
  'https://gist.githubusercontent.com/itstimwhite/07ec460956451da7632fe852934f21c5/raw/lanes-status.json';
export const FACTORY_HEARTBEAT_MAX_SILENCE_MS = 30 * 60 * 1000;
export const FACTORY_HEARTBEAT_SCHEMA = 'symphony-lanes-status/v1';
export const FACTORY_HEARTBEAT_SCHEMAS = Object.freeze([
  FACTORY_HEARTBEAT_SCHEMA,
  'symphony-lanes-status-unavailable/v1',
]);
export const FACTORY_HEARTBEAT_RECEIPT_ID =
  'github:jovie:factory-heartbeat-deadman';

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
  if (!FACTORY_HEARTBEAT_SCHEMAS.includes(parsed.schema))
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
 *   timeoutMs?: number,
 * }} [options]
 */
export async function checkFactoryHeartbeat(options = {}) {
  const fetchImpl = options.fetchImpl ?? fetch;
  const now = options.now ?? (() => Date.now());
  const url = options.url ?? FACTORY_HEARTBEAT_URL;
  const read = await readJson(fetchImpl, url, {}, options.timeoutMs);
  if (!read.ok) {
    if (read.reason === 'timeout' || read.reason === 'transport')
      return { ok: false, reason: 'heartbeat-unreachable' };
    if (typeof read.reason === 'string' && read.reason.startsWith('http-'))
      return { ok: false, reason: `heartbeat-${read.reason}` };
    return { ok: false, reason: `heartbeat-${read.reason ?? 'unreachable'}` };
  }
  return evaluateFactoryHeartbeat(
    JSON.stringify(read.body),
    now(),
    options.maxSilenceMs
  );
}
