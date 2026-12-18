#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"scripts/invariants/merge-group-git-transport-ratchet.baseline.json","semantic":"combine-safe"}
// JOV-17594: merge_group jobs fetch Git only through JovieInc/ci merge-group-checkout or
// git-retry, which ride out transport blips and exit 75 instead of ejecting the PR.
// Raw actions/checkout and bare `git fetch` (in run blocks or the .github/scripts they call) may shrink from the baseline, never grow.
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load as loadYaml } from 'js-yaml';

const ROOT = fileURLToPath(new URL('../..', import.meta.url));
const WORKFLOWS = '.github/workflows';
const BASELINE =
  'scripts/invariants/merge-group-git-transport-ratchet.baseline.json';
const RAW_CHECKOUT = /^actions\/checkout@/u;
const SCRIPT_REF = /\.github\/scripts\/[\w./-]+\.(?:sh|bash)\b/gu;
const BARE_FETCH =
  /(?:^|[\s;&|(`$])git(?:\s+(?:-c\s+\S+|-C\s+\S+|--?[\w-]+(?:=\S+)?))*\s+fetch\b/gu;

export function triggersMergeGroup(on) {
  if (typeof on === 'string') return on === 'merge_group';
  if (Array.isArray(on)) return on.includes('merge_group');
  return Boolean(on) && typeof on === 'object' && 'merge_group' in on;
}

function countFetches(run) {
  let count = 0;
  for (const line of String(run).split('\n')) {
    const code = line.replace(/(^|\s)#.*$/u, '');
    count += code.match(BARE_FETCH)?.length ?? 0;
  }
  return count;
}

function countRun(run, readScript) {
  let count = countFetches(run);
  for (const script of new Set(String(run).match(SCRIPT_REF) ?? [])) {
    const body = readScript(script);
    if (body !== undefined) count += countFetches(body);
  }
  return count;
}

export function countWorkflow(name, text, readScript = () => undefined) {
  /** @type {Record<string, any> | null} */
  const doc = /** @type {any} */ (loadYaml(text));
  if (!doc || typeof doc !== 'object') return {};
  if (!triggersMergeGroup(doc.on ?? doc.true)) return {};
  const found = {};
  for (const [job, spec] of Object.entries(doc.jobs ?? {})) {
    let checkout = 0;
    let fetch = 0;
    for (const step of spec?.steps ?? []) {
      if (typeof step?.uses === 'string' && RAW_CHECKOUT.test(step.uses))
        checkout += 1;
      if (step?.run) fetch += countRun(step.run, readScript);
    }
    if (checkout || fetch) found[`${name}#${job}`] = { checkout, fetch };
  }
  return found;
}

export function scan(root = ROOT) {
  const found = {};
  const readScript = path => {
    try {
      return readFileSync(join(root, path), 'utf8');
    } catch (error) {
      if (error.code === 'ENOENT') return undefined;
      throw error;
    }
  };
  const dir = join(root, WORKFLOWS);
  for (const file of readdirSync(dir).sort()) {
    if (!/\.ya?ml$/u.test(file)) continue;
    Object.assign(
      found,
      countWorkflow(file, readFileSync(join(dir, file), 'utf8'), readScript)
    );
  }
  return found;
}

export function compare(found, baseline) {
  const violations = [];
  const shrinkable = [];
  for (const key of new Set([
    ...Object.keys(found),
    ...Object.keys(baseline),
  ])) {
    for (const kind of ['checkout', 'fetch']) {
      const now = found[key]?.[kind] ?? 0;
      const allowed = baseline[key]?.[kind] ?? 0;
      if (now > allowed) violations.push({ key, kind, now, allowed });
      else if (now < allowed) shrinkable.push({ key, kind, now, allowed });
    }
  }
  return { violations, shrinkable };
}

const FIX = {
  checkout: 'use JovieInc/ci/actions/merge-group-checkout',
  fetch: 'use JovieInc/ci/actions/git-retry',
};

function main() {
  const found = scan();
  const path = resolve(ROOT, BASELINE);
  if (process.argv.includes('--write')) {
    writeFileSync(path, `${JSON.stringify(found, null, 2)}\n`);
  }
  const baseline = JSON.parse(readFileSync(path, 'utf8'));
  const { violations, shrinkable } = compare(found, baseline);
  for (const { key, kind, now, allowed } of violations) {
    console.error(
      `merge-group-git-transport: ${key} has ${now} raw ${kind} step(s) (allowed ${allowed}); ${FIX[kind]} so a network blip retries and exits 75 instead of ejecting the PR.`
    );
  }
  for (const { key, kind, now, allowed } of shrinkable) {
    console.error(
      `merge-group-git-transport: ${key} ${kind} dropped to ${now} (baseline ${allowed}); run with --write to lock in the paydown.`
    );
  }
  if (violations.length || shrinkable.length) {
    process.exitCode = 1;
    return;
  }
  const totals = Object.values(found).reduce(
    (sum, entry) => ({
      checkout: sum.checkout + entry.checkout,
      fetch: sum.fetch + entry.fetch,
    }),
    { checkout: 0, fetch: 0 }
  );
  console.log(
    `merge-group-git-transport: ${totals.checkout} raw checkouts and ${totals.fetch} bare fetches across ${Object.keys(found).length} merge_group jobs (baseline holds)`
  );
}

if (
  process.argv[1] &&
  resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  main();
}
