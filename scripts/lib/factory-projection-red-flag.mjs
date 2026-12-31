/**
 * Projection red flags (CAMT-90).
 *
 * A flag is a projection crossing past its deadline, or a sudden metric break
 * against the 7-day baseline. The owning loop remediates first. SMS to Tim
 * goes out on the existing founder-text path only when no live owner is
 * fixing it with a heartbeat.
 */
import { createHmac } from 'node:crypto';
import {
  MISS_OPTIONS,
  numericValue,
  RED_FLAG_THRESHOLD,
} from './factory-ratchet-forecast.mjs';

export const FOUNDER_TEXT_PATH = '/ovie/v1/customer-voice/alerts';
export const FOUNDER_TEXT_SCHEMA = 'jovie.founder-alert/v1';

const REMEDIATIONS = Object.freeze([
  'retry',
  'restart',
  'reassign',
  'open-fix',
]);

function dueMs(date) {
  if (!date) return NaN;
  return Date.parse(date.length === 10 ? `${date}T23:59:59.000Z` : date);
}

export function metricBreak(entry, history, threshold = RED_FLAG_THRESHOLD) {
  const sample = history?.samples?.[entry.id];
  const current = numericValue(entry.current);
  const baseline = numericValue(sample?.prior);
  if (current === null || baseline === null) return null;
  const scale = Math.max(
    Math.abs(baseline) * (threshold.scaleFraction ?? 0.1),
    threshold.minScale ?? 1e-9
  );
  const z = (current - baseline) / scale;
  const worse =
    entry.direction === 'higher' ? current < baseline : current > baseline;
  if (!worse || Math.abs(z) < threshold.z) return null;
  return {
    id: entry.id,
    kind: 'metric-break',
    owner: entry.owner ?? null,
    slaMinutes: entry.slaMinutes ?? null,
    oldValue: baseline,
    newValue: current,
    oldProjected: sample?.prior ?? baseline,
    newProjected: entry.forecast?.projected ?? current,
    z: Number(z.toFixed(3)),
    threshold: threshold.z,
  };
}

export function deadlineCross(item, nowMs = Date.now()) {
  const due = dueMs(
    item.dueDate || item.targetDate || item.forecast?.targetDate
  );
  if (!Number.isFinite(due)) return null;
  const projected = item.projectedCompletion || item.forecast?.projected;
  const projectedMs =
    typeof projected === 'string' ? Date.parse(projected) : NaN;
  const crossed =
    nowMs > due || (Number.isFinite(projectedMs) && projectedMs > due);
  if (!crossed) return null;
  if (item.verdict === 'hit' || item.forecast?.verdict === 'hit') return null;
  return {
    id: item.id,
    kind: 'deadline-cross',
    owner: item.owner ?? null,
    slaMinutes: item.slaMinutes ?? null,
    oldValue: item.dueDate || item.targetDate || item.forecast?.targetDate,
    newValue: item.projectedCompletion || item.forecast?.projected || null,
    oldProjected: item.dueDate || item.targetDate || item.forecast?.targetDate,
    newProjected: item.projectedCompletion || item.forecast?.projected || null,
  };
}

export function detectRedFlags(registry, history, nowMs = Date.now()) {
  const threshold = registry?.redFlagThreshold ?? RED_FLAG_THRESHOLD;
  const flags = [];
  for (const entry of registry?.entries ?? []) {
    const broken = metricBreak(entry, history, threshold);
    if (broken) flags.push(broken);
    if (entry.kind === 'named-metric') {
      const crossed = deadlineCross(
        {
          ...entry,
          dueDate: entry.forecast?.targetDate,
          projectedCompletion: entry.forecast?.projected,
          verdict: entry.forecast?.verdict,
        },
        nowMs
      );
      // A metric deadline cross is the projected miss past the target date,
      // not the numeric projection itself. Flag only when the target date
      // has passed and the forecast is still a miss.
      if (
        crossed &&
        Date.parse(
          `${String(entry.forecast?.targetDate).slice(0, 10)}T23:59:59.000Z`
        ) < nowMs
      ) {
        flags.push({ ...crossed, owner: entry.owner ?? null });
      }
    }
  }
  for (const item of registry?.initiatives ?? []) {
    const crossed = deadlineCross(item, nowMs);
    if (!crossed) continue;
    // Overdue Linear issues already fail loudly as projected misses.
    // SMS stays on company checkpoints and the kill date so the founder
    // path is not flooded by every dated issue.
    flags.push({
      ...crossed,
      smsEligible: item.kind === 'checkpoint' || item.kind === 'kill-date',
    });
  }
  return flags;
}

export function fixIsActive(flag, nowMs = Date.now()) {
  const owner = typeof flag.owner === 'string' ? flag.owner.trim() : '';
  const beat = Date.parse(flag.heartbeatAt || '');
  const slaMs = (flag.slaMinutes ?? 0) * 60_000;
  const heartbeatLive =
    Number.isFinite(beat) && (slaMs <= 0 || nowMs - beat <= slaMs);
  return Boolean(flag.fixInProgress) && owner.length > 0 && heartbeatLive;
}

export function founderTextBody(flag) {
  const slipped = flag.kind === 'metric-break' ? 'metric break' : 'deadline';
  return [
    `${flag.id} slipped (${slipped}).`,
    `Old: ${flag.oldProjected ?? flag.oldValue}.`,
    `New: ${flag.newProjected ?? flag.newValue}.`,
    `Options: ${MISS_OPTIONS.join('; ')}.`,
  ].join(' ');
}

export function queueFounderText(flag, queue) {
  const body = founderTextBody(flag);
  const alert = {
    schema: FOUNDER_TEXT_SCHEMA,
    path: FOUNDER_TEXT_PATH,
    id: `projection-${flag.id}`,
    kind: 'stuck',
    occurredAt: new Date().toISOString(),
    headline: `${flag.id} projection slipped`.slice(0, 120),
    lines: [body],
    state: 'queued',
  };
  queue.push(alert);
  return alert;
}

export function founderTextSignature(body, secret) {
  const key = secret?.trim();
  if (!key || Buffer.byteLength(key) < 32) return {};
  const digest = createHmac('sha256', key)
    .update(FOUNDER_TEXT_SCHEMA)
    .update('\0')
    .update(body)
    .digest('hex');
  return { 'x-jovie-customer-voice-signature': `sha256=${digest}` };
}

export function remediationFor(flag) {
  if (flag.kind === 'metric-break') return 'retry';
  if (flag.owner) return 'reassign';
  return 'open-fix';
}

/**
 * @param {object[]} flags
 * @param {{
 *   nowMs?: number,
 *   remediate?: (flag: object, action: string) => Promise<{ ok: boolean }>,
 *   queue?: object[],
 * }} [options]
 */
export async function handleRedFlags(
  flags,
  { nowMs = Date.now(), remediate, queue = [] } = {}
) {
  const handled = [];
  for (const flag of flags) {
    const action = remediationFor(flag);
    if (!REMEDIATIONS.includes(action)) continue;
    const result = remediate
      ? await remediate(flag, action)
      : { ok: false, reason: 'no_remediator' };
    const active = fixIsActive(flag, nowMs);
    let sms = null;
    if (!active && flag.smsEligible !== false)
      sms = queueFounderText(flag, queue);
    handled.push({
      id: flag.id,
      action,
      remediated: Boolean(result?.ok),
      sms: sms ? 'queued' : 'suppressed',
      reason: active ? 'active_fix' : 'no_live_owner',
    });
  }
  return { handled, queue };
}
