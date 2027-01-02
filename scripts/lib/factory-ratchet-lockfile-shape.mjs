/** Summarize ratchet lockfile JSON for the registry board. Read-only shaping. */

export function isRecord(value) {
  return value !== null && typeof value === 'object' && !Array.isArray(value);
}

export function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

export function isoTime(value) {
  if (!nonEmpty(value)) return null;
  const ms = Date.parse(value);
  return Number.isFinite(ms) ? ms : null;
}

export function summarizeLockfile(value) {
  if (!isRecord(value) && !Array.isArray(value)) return value ?? null;
  if (Array.isArray(value)) return { length: value.length };
  if (typeof value.count === 'number') return value.count;
  if (typeof value.maxAllowedFlakyTests === 'number')
    return value.maxAllowedFlakyTests;
  if (typeof value.p95GateSeconds === 'number') return value.p95GateSeconds;
  if (isRecord(value.slo) && typeof value.slo.p95GateSeconds === 'number')
    return value.slo.p95GateSeconds;
  if (typeof value.duplicateLinearKeys === 'number')
    return {
      duplicateLinearKeys: value.duplicateLinearKeys,
      headsOverRepairBudget: value.headsOverRepairBudget ?? null,
    };
  if (isRecord(value.files)) return { files: Object.keys(value.files).length };
  if (isRecord(value.entries))
    return { entries: Object.keys(value.entries).length };
  if (isRecord(value.metrics))
    return { metrics: Object.keys(value.metrics).length };
  return { keys: Object.keys(value).length };
}

export function lockfileLastUpdated(value, fallback) {
  if (!isRecord(value)) return fallback;
  for (const key of ['updatedAt', 'lockedAt', 'measuredAt', 'at', 'updated']) {
    if (isoTime(value[key]) !== null) {
      const raw = String(value[key]);
      return raw.length === 10 ? `${raw}T00:00:00.000Z` : raw;
    }
  }
  return fallback;
}
