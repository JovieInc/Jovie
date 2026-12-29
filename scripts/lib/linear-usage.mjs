import * as fs from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { credentialHash, LINEAR_API_URL } from './linear-cooldown.mjs';

const MAX_SCOPES_PER_HOUR = 16;

function headerNumber(headers, name) {
  if (!headers) return null;
  const raw =
    typeof headers.get === 'function' ? headers.get(name) : headers[name];
  const value = Number(raw);
  return Number.isFinite(value) ? value : null;
}

function budgetDimensions(headers) {
  return {
    requests: {
      remaining: headerNumber(headers, 'x-ratelimit-requests-remaining'),
      limit: headerNumber(headers, 'x-ratelimit-requests-limit'),
      reset: headerNumber(headers, 'x-ratelimit-requests-reset'),
    },
    complexity: {
      remaining: headerNumber(headers, 'x-ratelimit-complexity-remaining'),
      limit: headerNumber(headers, 'x-ratelimit-complexity-limit'),
      reset: headerNumber(headers, 'x-ratelimit-complexity-reset'),
    },
  };
}

export function linearOperationFamily(query = '') {
  const q = String(query).trimStart();
  if (q.startsWith('mutation')) return 'mutation';
  if (q.includes('state:{name:{eq:"Todo"}}')) return 'todo-inventory';
  if (q.includes('state:{name:{eq:"In Progress"}}')) return 'active-ownership';
  if (q.includes('issue(id:')) return 'exact-issue';
  if (q.includes('issues(')) return 'issue-inventory';
  return 'metadata';
}

export function linearUsageStateRoot(env = process.env, home = homedir()) {
  if (env.LANES_STATE) return env.LANES_STATE;
  if (env.JOVIE_API_STATE_DIR) return env.JOVIE_API_STATE_DIR;
  return join(home, '.local', 'state', 'jovie-lanes');
}

function sanitizeProducer(caller) {
  const name = String(caller ?? 'js-client')
    .replace(/[^a-z0-9._-]+/gi, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 64);
  return name || 'js-client';
}

function emptyFamilyRow() {
  return {
    httpAttempts: 0,
    cooldownSkips: 0,
    successes: 0,
    errors: 0,
    rateLimited: 0,
    complexityConsumed: null,
  };
}

/**
 * Bounded hourly Linear attempt accounting (mirrors lanes record_linear_usage).
 * Best-effort only; never throws.
 */
export function recordLinearUsage(
  {
    key,
    query = '',
    caller = 'js-client',
    outcome = 'success',
    headers = null,
    attempted = true,
  },
  env = process.env
) {
  try {
    if (!key) return;
    const family = linearOperationFamily(query);
    const allowed = new Set([
      'mutation',
      'todo-inventory',
      'active-ownership',
      'exact-issue',
      'issue-inventory',
      'metadata',
    ]);
    if (!allowed.has(family)) return;

    const root = linearUsageStateRoot(env);
    const path = join(root, 'linear-usage.json');
    fs.mkdirSync(root, { recursive: true, mode: 0o700 });
    let data = {};
    try {
      data = JSON.parse(fs.readFileSync(path, 'utf8'));
    } catch {
      data = {};
    }
    if (data.schema !== 'jovie-linear-usage/v1') {
      data = { schema: 'jovie-linear-usage/v1', windows: {} };
    }

    const now = Date.now() / 1000;
    const hour = Math.floor(now / 3600);
    const windows = {};
    for (const [name, row] of Object.entries(data.windows ?? {})) {
      const n = Number(name);
      if (n === hour || n === hour - 1) windows[name] = row;
    }
    const window = (windows[String(hour)] ??= {});
    const scope = credentialHash(key, LINEAR_API_URL);
    if (!window[scope] && Object.keys(window).length >= MAX_SCOPES_PER_HOUR)
      return;

    const producer = sanitizeProducer(caller);
    const scopeRow = (window[scope] ??= {});
    const producerRow = (scopeRow[producer] ??= {});
    const entry = { ...emptyFamilyRow(), ...(producerRow[family] ?? {}) };

    if (attempted) entry.httpAttempts += 1;
    else entry.cooldownSkips += 1;

    const complexity = headerNumber(headers, 'x-complexity');
    if (complexity !== null && complexity >= 0) {
      entry.complexityConsumed = (entry.complexityConsumed ?? 0) + complexity;
    }
    if (attempted) {
      if (outcome === 'success') entry.successes += 1;
      else entry.errors += 1;
      if (outcome === 'rate-limited') entry.rateLimited += 1;
    }
    entry.observedAt = now;
    if (headers) entry.quotaObservations = budgetDimensions(headers);
    producerRow[family] = entry;
    scopeRow[producer] = producerRow;
    window[scope] = scopeRow;

    const payload = {
      schema: 'jovie-linear-usage/v1',
      observedAt: now,
      coverage:
        'JS linearRequest transport; HTTP attempts per caller, not server-accepted requests',
      windows,
    };
    if (headers) payload.lastQuotaObservations = budgetDimensions(headers);
    const tmp = join(root, `.linear-usage.${process.pid}.tmp`);
    fs.writeFileSync(tmp, JSON.stringify(payload));
    fs.renameSync(tmp, path);
  } catch {
    // telemetry must not block filing
  }
}
