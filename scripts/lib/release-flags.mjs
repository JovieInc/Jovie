/**
 * Release-flag lifecycle (JOV-17470). Pure half: parse the flags declared in
 * code, validate canon/release-flags.json against the doctrine in
 * canon/RELEASE_LOOP.md ("Flags: a surface's first launch only"), and plan
 * the sweep that removes stale or expired release flags.
 *
 * Kinds:
 * - release: a surface's first launch. Owner, issue, hold class, expiry inside
 *   the hold class, a gate workflow and both-path tests are required.
 * - kill_switch: one per surface. Its default serves the feature; flipping it
 *   only rolls back, so rollbackValue must differ from the code default.
 * - internal: non-core internal tooling (OS §1.16). Owner and reason required.
 * Flags that predate the doctrine sit in "legacy", a list that only shrinks.
 */

export const LEDGER_SCHEMA = 'jovie-release-flags/v1';
export const LEDGER_PATH = 'canon/release-flags.json';
export const CODE_FLAGS_PATH = 'apps/web/lib/flags/code-flags.ts';
export const APP_FLAGS_PATH = 'apps/web/lib/flags/contracts.ts';
export const DISCOVERABILITY_FLAGS_PATH =
  'apps/web/lib/flags/discoverability-defaults.ts';
export const LEGACY_CEILING = 40;
export const KINDS = Object.freeze(['release', 'kill_switch', 'internal']);
export const SOURCES = Object.freeze(['code', 'app']);

const DAY_MS = 86_400_000;
const NAME = /^[A-Z][A-Z0-9_]*$/u;
const ISSUE = /^JOV-\d+$/u;
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/u;

function objectBlock(source, declaration) {
  const start = source.indexOf(declaration);
  if (start === -1) return null;
  const open = source.indexOf('{', start);
  let depth = 0;
  for (let index = open; index < source.length; index += 1) {
    const char = source[index];
    if (char === '{') depth += 1;
    if (char === '}') {
      depth -= 1;
      if (depth === 0) return source.slice(open + 1, index);
    }
  }
  return null;
}

function stripComments(block) {
  return block.replace(/\/\*[\s\S]*?\*\//gu, '').replace(/\/\/[^\n]*/gu, '');
}

/** Boolean defaults declared as top-level keys of an object literal. */
export function parseBooleanObject(source, declaration) {
  const block = objectBlock(source, declaration);
  if (block === null) {
    throw new Error(`release-flags: cannot find ${declaration}`);
  }
  const flags = new Map();
  const spreads = [];
  for (const line of stripComments(block).split('\n')) {
    const entry = line.match(
      /^\s*([A-Z][A-Z0-9_]*)\s*:\s*(true|false)\s*,?\s*$/u
    );
    if (entry) flags.set(entry[1], entry[2] === 'true');
    const spread = line.match(/^\s*\.\.\.([A-Z][A-Z0-9_]*)\s*,?\s*$/u);
    if (spread) spreads.push(spread[1]);
  }
  return { flags, spreads };
}

/**
 * @param {(path: string) => string} readText
 * @returns {Map<string, { source: 'code' | 'app', defaultValue: boolean }>}
 */
export function readDeclaredFlags(readText) {
  const declared = new Map();
  const code = parseBooleanObject(
    readText(CODE_FLAGS_PATH),
    'export const CODE_FLAGS'
  );
  for (const [name, defaultValue] of code.flags) {
    declared.set(name, { source: 'code', defaultValue });
  }
  const app = parseBooleanObject(
    readText(APP_FLAGS_PATH),
    'export const APP_FLAG_DEFAULTS'
  );
  const appFlags = new Map(app.flags);
  for (const spread of app.spreads) {
    if (spread !== 'DISCOVERABILITY_FLAGS') {
      throw new Error(
        `release-flags: unknown spread ...${spread} in APP_FLAG_DEFAULTS`
      );
    }
    const nested = parseBooleanObject(
      readText(DISCOVERABILITY_FLAGS_PATH),
      'export const DISCOVERABILITY_FLAGS'
    );
    for (const [name, value] of nested.flags) {
      if (!appFlags.has(name)) appFlags.set(name, value);
    }
  }
  for (const [name, defaultValue] of appFlags) {
    if (declared.has(name)) {
      throw new Error(
        `release-flags: ${name} is declared as both a code flag and an app flag`
      );
    }
    declared.set(name, { source: 'app', defaultValue });
  }
  return declared;
}

export function parseDate(value) {
  if (typeof value !== 'string' || !ISO_DATE.test(value)) return null;
  const ms = Date.parse(`${value}T00:00:00Z`);
  if (Number.isNaN(ms)) return null;
  return new Date(ms).toISOString().slice(0, 10) === value ? ms : null;
}

export function todayUtc(nowMs) {
  return new Date(nowMs).toISOString().slice(0, 10);
}

function nonEmpty(value) {
  return typeof value === 'string' && value.trim().length > 0;
}

function validateRelease(flag, ledger, exists, errors) {
  const where = `release flag ${flag.name}`;
  if (flag.source !== 'code') {
    errors.push(
      `${where}: release flags are code flags (FEATURE_<NAME> env override) so CI can run both paths and the sweep can remove them; declare it in ${CODE_FLAGS_PATH}`
    );
  }
  const hold = ledger.holdClasses?.[flag.hold];
  if (!hold) {
    errors.push(
      `${where}: hold must be one of ${Object.keys(ledger.holdClasses ?? {}).join(', ')} (confidence x blast radius)`
    );
  }
  const created = parseDate(flag.createdAt);
  const expires = parseDate(flag.expiresAt);
  if (created === null) {
    errors.push(`${where}: createdAt must be an ISO date (YYYY-MM-DD)`);
  }
  if (expires === null) {
    errors.push(
      `${where}: expiresAt is required; every release flag expires (YYYY-MM-DD)`
    );
  }
  if (created !== null && expires !== null) {
    if (expires <= created) {
      errors.push(`${where}: expiresAt must be after createdAt`);
    } else if (hold && (expires - created) / DAY_MS > hold.maxHoldDays) {
      errors.push(
        `${where}: hold ${flag.hold} allows at most ${hold.maxHoldDays} day(s); expiresAt is ${(expires - created) / DAY_MS} day(s) after createdAt`
      );
    }
  }
  const workflow = flag.gate?.workflow;
  if (!nonEmpty(workflow) || !/^[\w.-]+\.ya?ml$/u.test(workflow)) {
    errors.push(
      `${where}: gate.workflow must name the .github/workflows file whose green main run is the expiry gate receipt`
    );
  } else if (!exists(`.github/workflows/${workflow}`)) {
    errors.push(
      `${where}: gate workflow .github/workflows/${workflow} does not exist`
    );
  }
  if (!Array.isArray(flag.tests) || flag.tests.length === 0) {
    errors.push(
      `${where}: tests must list the surface's test files; CI runs them with the flag on and off`
    );
  } else {
    for (const test of flag.tests) {
      if (!nonEmpty(test) || !test.startsWith('apps/web/')) {
        errors.push(`${where}: test ${test} must be a path under apps/web/`);
      } else if (!exists(test)) {
        errors.push(`${where}: test ${test} does not exist`);
      }
    }
  }
  if (flag.fullRollout !== undefined) {
    const rollout = flag.fullRollout;
    if (
      typeof rollout?.value !== 'boolean' ||
      parseDate(rollout?.since) === null
    ) {
      errors.push(
        `${where}: fullRollout needs a boolean value and an ISO since date`
      );
    }
  }
}

/**
 * @param {{
 *   ledger: any,
 *   declared: Map<string, { source: string, defaultValue: boolean }>,
 *   exists: (path: string) => boolean,
 *   baseLedger?: any,
 * }} input
 * @returns {string[]} errors
 */
export function validateLedger({ ledger, declared, exists, baseLedger }) {
  const errors = [];
  if (ledger?.schema !== LEDGER_SCHEMA) {
    errors.push(`ledger schema must be ${LEDGER_SCHEMA}`);
    return errors;
  }
  if (!Number.isInteger(ledger.staleAfterDays) || ledger.staleAfterDays < 1) {
    errors.push('staleAfterDays must be a positive integer');
  }
  for (const [id, hold] of Object.entries(ledger.holdClasses ?? {})) {
    if (!Number.isInteger(hold?.maxHoldDays) || hold.maxHoldDays < 1) {
      errors.push(`holdClasses.${id}.maxHoldDays must be a positive integer`);
    }
  }
  const flags = Array.isArray(ledger.flags) ? ledger.flags : [];
  const legacy = Array.isArray(ledger.legacy) ? ledger.legacy : [];
  const seen = new Set();
  const killSwitchSurfaces = new Map();

  for (const entry of [...flags, ...legacy]) {
    if (!NAME.test(entry?.name ?? '')) {
      errors.push(`invalid flag name ${JSON.stringify(entry?.name)}`);
      continue;
    }
    if (seen.has(entry.name)) {
      errors.push(`${entry.name} appears more than once in the ledger`);
    }
    seen.add(entry.name);
    const code = declared.get(entry.name);
    if (!code) {
      errors.push(
        `${entry.name} is in ${LEDGER_PATH} but not declared in code; remove the ledger entry with the flag`
      );
    } else if (code.source !== entry.source) {
      errors.push(
        `${entry.name}: ledger source ${entry.source} does not match code (${code.source})`
      );
    }
  }

  for (const flag of flags) {
    if (!NAME.test(flag?.name ?? '')) continue;
    const where = `${flag.kind ?? 'flag'} ${flag.name}`;
    if (!KINDS.includes(flag.kind)) {
      errors.push(`${flag.name}: kind must be one of ${KINDS.join(', ')}`);
      continue;
    }
    if (!SOURCES.includes(flag.source)) {
      errors.push(`${where}: source must be one of ${SOURCES.join(', ')}`);
    }
    if (!nonEmpty(flag.owner)) errors.push(`${where}: owner is required`);
    if (!nonEmpty(flag.surface)) errors.push(`${where}: surface is required`);
    if (!ISSUE.test(flag.issue ?? '')) {
      errors.push(`${where}: issue must be a Linear key like JOV-123`);
    }
    if (flag.kind === 'release') {
      validateRelease(flag, ledger, exists, errors);
    } else if (flag.kind === 'kill_switch') {
      const code = declared.get(flag.name);
      if (typeof flag.rollbackValue !== 'boolean') {
        errors.push(`${where}: rollbackValue (boolean) is required`);
      } else if (code && code.defaultValue === flag.rollbackValue) {
        errors.push(
          `${where}: the default must serve the feature and the switch only rolls back, so rollbackValue must differ from the code default (${code.defaultValue})`
        );
      }
      if (nonEmpty(flag.surface)) {
        const other = killSwitchSurfaces.get(flag.surface);
        if (other) {
          errors.push(
            `${where}: surface ${flag.surface} already has kill switch ${other}; one per surface`
          );
        }
        killSwitchSurfaces.set(flag.surface, flag.name);
      }
    } else if (!nonEmpty(flag.reason)) {
      errors.push(`${where}: reason is required for internal tooling flags`);
    }
  }

  for (const [name, code] of declared) {
    if (!seen.has(name)) {
      errors.push(
        `${name} (${code.source} flag) has no entry in ${LEDGER_PATH}; add it with kind, owner, issue, and for a release flag a hold class and expiry`
      );
    }
  }

  if (legacy.length > LEGACY_CEILING) {
    errors.push(
      `legacy has ${legacy.length} flags; the ceiling is ${LEGACY_CEILING} and only shrinks. New flags go in flags[] with full metadata`
    );
  }
  if (baseLedger && Array.isArray(baseLedger.legacy)) {
    const baseNames = new Set(baseLedger.legacy.map(entry => entry?.name));
    for (const entry of legacy) {
      if (!baseNames.has(entry?.name)) {
        errors.push(
          `${entry?.name} was added to legacy; legacy only shrinks. Declare it in flags[] with full metadata`
        );
      }
    }
  }
  return errors;
}

/** Live release flags CI runs with FEATURE_<NAME>=true and =false. */
export function bothPathMatrix(ledger) {
  return (ledger.flags ?? [])
    .filter(flag => flag.kind === 'release' && flag.source === 'code')
    .map(flag => ({
      name: flag.name,
      env: `FEATURE_${flag.name}`,
      tests: [...flag.tests],
    }));
}

/**
 * Decide what the sweep does for each release flag today.
 * - remove (stale): served one value to everyone for staleAfterDays.
 * - expired: past expiresAt; the gate receipt decides remove (on) or repair.
 * @returns {Array<{ name: string, action: 'remove' | 'expired', reason: string, value?: boolean, gateWorkflow?: string, owner: string, issue: string }>}
 */
export function planSweep(ledger, nowMs) {
  /** @type {Array<{ name: string, action: 'remove' | 'expired', reason: string, value?: boolean, gateWorkflow?: string, owner: string, issue: string }>} */
  const plan = [];
  const staleMs = (ledger.staleAfterDays ?? 7) * DAY_MS;
  for (const flag of ledger.flags ?? []) {
    if (flag.kind !== 'release') continue;
    const base = { name: flag.name, owner: flag.owner, issue: flag.issue };
    const since = parseDate(flag.fullRollout?.since);
    if (since !== null && nowMs - since >= staleMs) {
      plan.push({
        ...base,
        action: 'remove',
        value: flag.fullRollout.value,
        reason: `served ${flag.fullRollout.value} to everyone since ${flag.fullRollout.since}`,
      });
      continue;
    }
    const expires = parseDate(flag.expiresAt);
    if (expires !== null && nowMs >= expires) {
      plan.push({
        ...base,
        action: 'expired',
        gateWorkflow: flag.gate?.workflow,
        reason: `expired ${flag.expiresAt}`,
      });
    }
  }
  return plan;
}

/** Resolve an expired flag with its gate receipt: on for everyone, or repair. */
export function resolveExpired(item, gateConclusion) {
  if (item.action !== 'expired') return item;
  if (gateConclusion === 'success') {
    return {
      ...item,
      action: 'remove',
      value: true,
      reason: `${item.reason}; gate ${item.gateWorkflow} is green on main, so it turns on for everyone`,
    };
  }
  return {
    ...item,
    action: 'repair',
    reason: `${item.reason}; gate ${item.gateWorkflow} is ${gateConclusion ?? 'missing'} on main`,
  };
}

/**
 * Flag names the launch/core dark-merge check accepts: unexpired release flags
 * and kill switches. An expired release flag drops out, so its reads fail again.
 */
export function sanctionedFlagNames(ledger, nowMs) {
  const names = new Set();
  for (const flag of ledger.flags ?? []) {
    if (flag.kind === 'kill_switch') names.add(flag.name);
    const expires = parseDate(flag.expiresAt);
    if (flag.kind === 'release' && expires !== null && nowMs < expires) {
      names.add(flag.name);
    }
  }
  return names;
}
