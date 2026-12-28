/**
 * Promised results (JOV-14474). An action used to count as proven after one
 * result: "Pay and become Pro" passed because the plan turned on, while the
 * email it also promises sat behind an off switch for months. So:
 *
 * - every core action lists each result it promises the customer;
 * - a result is proven by the test line that reads it, or it is a gap with an
 *   issue. A proven result never turns back into a gap;
 * - every switch that is off in code says which promised result it withholds,
 *   or why nobody was promised one. A withheld result cannot count as proven.
 */

const ISSUE = /^JOV-\d+$/u;
const KEBAB = /^[a-z0-9-]+$/u;

/**
 * @typedef {{ id: string, promise: string, proof?: { file: string, reads: string }, gap?: string, issue?: string }} PromisedResult
 * @typedef {{ withholds?: string, promisedNothing?: string }} OffSwitch
 * @typedef {{ actions: Array<{ id: string, core?: boolean, checks?: Array<{ test: string }>, results?: PromisedResult[] }>, offSwitches?: Record<string, OffSwitch> }} ResultsRegistry
 */

/** Every result as `action/result`. @param {ResultsRegistry | null} registry */
export function promisedResults(registry) {
  /** @type {Map<string, PromisedResult>} */
  const results = new Map();
  for (const action of registry?.actions ?? [])
    for (const result of action.results ?? [])
      results.set(`${action.id}/${result.id}`, result);
  return results;
}

/**
 * @param {ResultsRegistry} registry
 * @param {{ readFile: (file: string) => string | null, switches: Map<string, { defaultValue: boolean }> }} context
 */
export function validateResults(registry, { readFile, switches }) {
  const errors = [];
  for (const action of registry.actions) {
    if (action.core && !action.results?.length)
      errors.push(
        `action ${action.id}: list every result it promises the customer in results`
      );
    const titles = new Set((action.checks ?? []).map(check => check.test));
    const seen = new Set();
    for (const result of action.results ?? []) {
      const where = `result ${action.id}/${result.id}`;
      if (!KEBAB.test(result.id ?? '') || seen.has(result.id))
        errors.push(`${where}: id must be kebab-case and unique`);
      seen.add(result.id);
      if (!result.promise?.trim())
        errors.push(`${where}: say what the customer was promised`);
      if (Boolean(result.proof) === Boolean(result.gap))
        errors.push(`${where}: needs either proof or gap, not both`);
      if (result.gap && !ISSUE.test(result.issue ?? ''))
        errors.push(`${where}: a gap needs the issue that closes it`);
      if (!result.proof) continue;
      const { file, reads } = result.proof;
      const source = file ? readFile(file) : null;
      if (source === null)
        errors.push(`${where}: proof file ${file} does not exist`);
      else if (!reads || !source.includes(reads))
        errors.push(
          `${where}: nothing in ${file} reads it ("${reads}" is not there)`
        );
      else if (titles.has(reads))
        errors.push(
          `${where}: a test title proves nothing; quote the line that reads the result`
        );
    }
  }
  const results = promisedResults(registry);
  const declared = registry.offSwitches ?? {};
  for (const [name, { defaultValue }] of switches) {
    if (defaultValue) continue;
    const entry = declared[name];
    if (!entry)
      errors.push(
        `switch ${name} is off: say which promised result it withholds, or why nobody was promised one, in offSwitches`
      );
    else if (Boolean(entry.withholds) === Boolean(entry.promisedNothing))
      errors.push(
        `switch ${name}: needs either withholds or promisedNothing, not both`
      );
    else if (entry.withholds) {
      const result = results.get(entry.withholds);
      if (!result)
        errors.push(
          `switch ${name}: ${entry.withholds} is not a promised result`
        );
      else if (result.proof)
        errors.push(
          `result ${entry.withholds}: counts as proven, but switch ${name} is off, so no customer gets it`
        );
    }
  }
  return errors;
}

/** @param {ResultsRegistry | null} base @param {ResultsRegistry} head */
export function compareResults(base, head) {
  const errors = [];
  const now = promisedResults(head);
  const actions = new Set(head.actions.map(action => action.id));
  for (const [key, result] of promisedResults(base)) {
    const [action] = key.split('/');
    if (!now.has(key) && actions.has(action))
      errors.push(
        `result ${key} was dropped: a promise leaves this list only with its action`
      );
    if (result.proof && now.get(key)?.gap)
      errors.push(`result ${key} was proven and is now a gap`);
  }
  return errors;
}

/** Entries for a switch that is on or gone. A warning, so removing a switch never blocks. */
export function staleSwitches(registry, switches) {
  return Object.keys(registry.offSwitches ?? {}).filter(
    name => switches.get(name)?.defaultValue !== false
  );
}

/** One line per promise no customer is proven to get. @param {ResultsRegistry} registry */
export function missingResults(registry) {
  return [...promisedResults(registry)]
    .filter(([, result]) => result.gap)
    .map(([key, result]) => `${key} (${result.issue}): ${result.gap}`);
}
