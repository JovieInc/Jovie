/**
 * Registry validation + merge-base ratchet for outcome coverage (JOV-14474).
 */

export const SCHEMA = 'jovie.outcome-coverage/v1';
export const REGISTRY_PATH = 'docs/product/outcome-coverage.json';
export const INVENTORY_PATH =
  'docs/product/generated/artist-launch-inventory.json';
export const CHAT_TOOLS_PATH = 'apps/web/lib/chat/chat-tool-inventory.ts';
export const RUN_KINDS = Object.freeze([
  'pr',
  'merge',
  'nightly',
  'prod-postdeploy',
]);
const READ_ONLY_METHODS = new Set(['GET', 'HEAD', 'OPTIONS']);
const HTTP_METHODS = new Set([
  'GET',
  'HEAD',
  'OPTIONS',
  'POST',
  'PUT',
  'PATCH',
  'DELETE',
]);

/** @param {string} source */
export function parseChatToolIds(source) {
  const block = /CHAT_ROUTE_TOOL_IDS\s*=\s*\[([\s\S]*?)\]\s*as const/u.exec(
    source
  );
  if (!block)
    throw new Error(`CHAT_ROUTE_TOOL_IDS not found in ${CHAT_TOOLS_PATH}`);
  return [...block[1].matchAll(/['"]([A-Za-z0-9_]+)['"]/gu)].map(m => m[1]);
}

/**
 * @param {{ inventory: Array<{ source: string, kind: string, surface: string, methods?: string[], export?: string }> }} inventory
 */
export function requiredEntryPoints(inventory) {
  const required = [];
  for (const record of inventory.inventory) {
    if (record.surface === 'deferred') continue;
    if (record.kind === 'handler') {
      for (const method of record.methods ?? []) {
        if (!READ_ONLY_METHODS.has(method))
          required.push(`${record.source}#${method}`);
      }
    } else if (record.kind === 'action' && record.export) {
      required.push(`${record.source}#${record.export}`);
    }
  }
  return required.sort();
}

/** @param {string} source @param {string} name */
export function hasExport(source, name) {
  const escaped = name.replace(/[$]/gu, '\\$');
  return new RegExp(
    `export\\s+(?:async\\s+)?(?:function\\s*\\*?\\s*|const\\s+|let\\s+)${escaped}\\b|export\\s*\\{[^}]*\\b(?:as\\s+)?${escaped}\\b[^}]*\\}`,
    'u'
  ).test(source);
}

/** @param {{ checks?: unknown[] }} action */
const isGap = action => !action.checks?.length;

/** @param {{ file: string, test: string }} check */
const checkKey = check => JSON.stringify([check.file, check.test]);

/**
 * @typedef {{ file: string, test: string, runs: string, covers?: string[] }} OutcomeCheck
 * @typedef {{ id: string, label?: string, core?: boolean, entryPoints?: string[], chatTools?: string[], checks?: OutcomeCheck[], gap?: string, note?: string }} OutcomeAction
 * @typedef {{ schema?: string, actions: OutcomeAction[] }} OutcomeRegistry
 * @typedef {{ allowGaps?: boolean }} ValidateOptions
 */

/**
 * @param {OutcomeRegistry} registry
 * @param {{ chatTools: string[], required: string[], readFile: (file: string) => string | null }} context
 * @param {ValidateOptions} [options]
 */
export function validateRegistry(registry, context, options = {}) {
  const allowGaps = options.allowGaps === true;
  const errors = [];
  if (registry.schema !== SCHEMA)
    errors.push(`schema must be ${SCHEMA}, got ${registry.schema}`);
  if (!Array.isArray(registry.actions)) {
    errors.push('actions must be an array');
    return errors;
  }
  const ids = new Set();
  const toolOwner = new Map();
  const entryOwner = new Map();
  for (const action of registry.actions) {
    const where = `action ${action.id ?? '(no id)'}`;
    if (!action.id || !/^[a-z0-9-]+$/u.test(action.id))
      errors.push(`${where}: id must be kebab-case`);
    if (ids.has(action.id)) errors.push(`${where}: duplicate id`);
    ids.add(action.id);
    for (const tool of action.chatTools ?? []) {
      if (toolOwner.has(tool))
        errors.push(
          `chat tool ${tool} is mapped twice (${toolOwner.get(tool)}, ${action.id})`
        );
      toolOwner.set(tool, action.id);
    }
    for (const entry of action.entryPoints ?? []) {
      if (entryOwner.has(entry))
        errors.push(
          `entry point ${entry} is mapped twice (${entryOwner.get(entry)}, ${action.id})`
        );
      entryOwner.set(entry, action.id);
      const [file, name] = entry.split('#');
      const source = file ? context.readFile(file) : null;
      if (!name)
        errors.push(`${where}: entry point ${entry} needs file#export`);
      else if (source === null)
        errors.push(`${where}: entry point file ${file} does not exist`);
      else if (!hasExport(source, name))
        errors.push(
          `${where}: ${file} has no export ${name}${HTTP_METHODS.has(name) ? ' handler' : ''}`
        );
    }
    const members = new Set([
      ...(action.chatTools ?? []),
      ...(action.entryPoints ?? []),
    ]);
    const checks = action.checks ?? [];
    for (const check of checks) {
      if (!RUN_KINDS.includes(check.runs))
        errors.push(
          `${where}: check runs "${check.runs}" must be one of ${RUN_KINDS.join(', ')}`
        );
      const source = check.file ? context.readFile(check.file) : null;
      if (source === null)
        errors.push(`${where}: check file ${check.file} does not exist`);
      else if (!check.test || !source.includes(check.test))
        errors.push(
          `${where}: check test "${check.test}" is not in ${check.file}`
        );
      if (check.covers !== undefined) {
        if (
          !Array.isArray(check.covers) ||
          check.covers.length === 0 ||
          new Set(check.covers).size !== check.covers.length ||
          check.covers.some(
            member => typeof member !== 'string' || !members.has(member)
          )
        ) {
          errors.push(
            `${where}: check covers must list unique members of this action`
          );
        }
      }
    }
    if (!checks.length) {
      if (!action.gap) {
        errors.push(
          `${where}: has no outcome check, so it needs a gap reason (or add the check)`
        );
      } else if (!allowGaps) {
        errors.push(
          `${where}: has no outcome check (zero-gap policy: add an explicit outcome check)`
        );
      }
    }
    if (checks.length && action.gap)
      errors.push(`${where}: has a check, so drop its gap reason`);
  }
  for (const tool of context.chatTools) {
    if (!toolOwner.has(tool))
      errors.push(
        `chat tool ${tool} has no action in ${REGISTRY_PATH}: add it to one with an outcome check`
      );
  }
  const known = new Set(context.chatTools);
  for (const [tool, owner] of toolOwner) {
    if (!known.has(tool))
      errors.push(
        `action ${owner}: chat tool ${tool} is not in CHAT_ROUTE_TOOL_IDS`
      );
  }
  for (const entry of context.required) {
    if (!entryOwner.has(entry))
      errors.push(
        `core mutation ${entry} has no action in ${REGISTRY_PATH}: add it to one with an outcome check`
      );
  }
  return errors;
}

/** @param {OutcomeRegistry | null} base @param {OutcomeRegistry} head */
export function compareWithBase(base, head) {
  if (!base) return [];
  const errors = [];
  const baseIds = new Set(base.actions.map(action => action.id));
  const baseGapIds = new Set(
    base.actions.filter(isGap).map(action => action.id)
  );
  const baseTools = new Set(base.actions.flatMap(a => a.chatTools ?? []));
  const baseEntries = new Set(base.actions.flatMap(a => a.entryPoints ?? []));
  /** @type {Map<string, string>} */
  const baseMemberOwner = new Map();
  /** @type {Set<string>} */
  const baseExplicitlyCovered = new Set();
  for (const action of base.actions) {
    for (const tool of action.chatTools ?? [])
      baseMemberOwner.set(tool, action.id);
    for (const entry of action.entryPoints ?? [])
      baseMemberOwner.set(entry, action.id);
    for (const check of action.checks ?? []) {
      if (Array.isArray(check.covers)) {
        for (const member of check.covers) baseExplicitlyCovered.add(member);
      }
    }
  }
  const baselineChecks = new Set(
    base.actions.flatMap(a => (a.checks ?? []).map(checkKey))
  );

  for (const action of head.actions) {
    if (isGap(action)) {
      if (!baseIds.has(action.id))
        errors.push(
          `new action ${action.id} has no outcome check: new actions ship with one`
        );
      for (const tool of action.chatTools ?? []) {
        if (!baseTools.has(tool))
          errors.push(
            `new chat tool ${tool} sits on ${action.id}, which has no outcome check: add the check in this PR`
          );
      }
      for (const entry of action.entryPoints ?? []) {
        if (!baseEntries.has(entry))
          errors.push(
            `new entry point ${entry} sits on ${action.id}, which has no outcome check: add the check in this PR`
          );
      }
      continue;
    }

    const checks = action.checks ?? [];
    const newChecks = checks.filter(
      check => !baselineChecks.has(checkKey(check))
    );
    const newCoveredMembers = new Set(
      newChecks.flatMap(check =>
        Array.isArray(check.covers) ? check.covers : []
      )
    );
    const allCoveredMembers = new Set(
      checks.flatMap(check => (Array.isArray(check.covers) ? check.covers : []))
    );
    const isNewAction = !baseIds.has(action.id);
    const closedGapAction = baseGapIds.has(action.id);

    /** @type {Array<[string, string[], Set<string>]>} */
    const memberGroups = [
      ['chat tool', action.chatTools ?? [], baseTools],
      ['entry point', action.entryPoints ?? [], baseEntries],
    ];
    for (const [label, members, existing] of memberGroups) {
      for (const member of members) {
        if (isNewAction || closedGapAction) {
          if (!newCoveredMembers.has(member)) {
            errors.push(
              `${isNewAction ? 'new' : 'closed gap'} action ${action.id} ${label} ${member} has no explicit outcome check: list it in a new check's covers`
            );
          }
          continue;
        }
        if (!existing.has(member)) {
          if (!newCoveredMembers.has(member)) {
            errors.push(
              `new ${label} ${member} sits on ${action.id}: add an explicit outcome check for this member`
            );
          }
          continue;
        }
        const previousOwner = baseMemberOwner.get(member);
        if (previousOwner && previousOwner !== action.id) {
          if (!newCoveredMembers.has(member)) {
            errors.push(
              `moved ${label} ${member} to ${action.id}: add an explicit outcome check for this member`
            );
          }
          continue;
        }
        if (
          baseExplicitlyCovered.has(member) &&
          !allCoveredMembers.has(member)
        ) {
          errors.push(
            `${label} ${member} on ${action.id} lost its explicit outcome check coverage`
          );
        }
      }
    }
  }

  const baseGaps = base.actions.filter(isGap).length;
  const headGaps = head.actions.filter(isGap).length;
  if (headGaps > baseGaps)
    errors.push(
      `gap list grew from ${baseGaps} to ${headGaps}: it can only shrink`
    );
  return errors;
}

/** @param {OutcomeRegistry} registry */
export function summarize(registry) {
  const actions = registry.actions;
  const gaps = actions.filter(isGap);
  const tools = actions.flatMap(a => a.chatTools ?? []);
  const checkedTools = actions
    .filter(a => !isGap(a))
    .flatMap(a => a.chatTools ?? []);
  return {
    actions: actions.length,
    covered: actions.length - gaps.length,
    gaps: gaps.length,
    coreGaps: gaps.filter(a => a.core).map(a => a.id),
    chatTools: tools.length,
    chatToolsChecked: checkedTools.length,
  };
}

/** @param {OutcomeRegistry} registry @param {string[]} changed */
export function gapTouches(registry, changed) {
  const touched = new Set(changed);
  const warnings = [];
  for (const action of registry.actions) {
    if (!isGap(action)) continue;
    const files = new Set(
      (action.entryPoints ?? []).map(entry => entry.split('#')[0])
    );
    for (const file of files) {
      if (touched.has(file))
        warnings.push(
          `${file} changed, and ${action.id} still has no outcome check (${action.gap}): add the check in this PR`
        );
    }
  }
  return warnings;
}
