/**
 * Sparse-checkout import closure for GitHub workflows (JOV-17472).
 *
 * A sparse checkout must hold every file its job executes and every local
 * file those scripts import. A hand-typed list drifts as soon as a helper
 * moves on main, so lists are generated: a `# sparse-closure:` marker above
 * `sparse-checkout:` names the non-code roots (version files, JSON read at
 * runtime) and scripts/workflow-dependency-skew-guard.mjs writes the rest
 * from the job's `uses: ./` actions, executed scripts and their imports.
 */
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  executedScriptPaths,
  importClosure,
  inlinePythonModules,
  normalizeSparse,
  sparseImportGaps,
} from './sparse-checkout-closure.mjs';

/**
 * @param {string} workflow
 */
export function sparseCheckoutLists(workflow) {
  /** @type {string[][]} */
  const lists = [];
  const lines = workflow.split('\n');
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    const inline = line.match(/^(\s+)sparse-checkout:\s+(\S.*?)\s*$/);
    if (inline && inline[2] !== '|') {
      lists.push([inline[2].replace(/^['"]|['"]$/g, '')]);
      continue;
    }
    const block = line.match(/^(\s+)sparse-checkout:\s*\|\s*$/);
    if (!block) continue;
    const keyIndent = block[1].length;
    /** @type {string[]} */
    const paths = [];
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      const next = lines[cursor] ?? '';
      if (next.trim() === '') continue;
      const item = next.match(/^(\s+)(\S.*)$/);
      if (!item || item[1].length <= keyIndent) break;
      paths.push(item[2].trim());
      index = cursor;
    }
    lists.push(paths);
  }
  return lists;
}

/**
 * @param {string} jobText
 */
export function jobSteps(jobText) {
  /** @type {string[][]} */
  const steps = [];
  for (const line of jobText.split('\n')) {
    if (/^ {6}- /.test(line)) steps.push([line]);
    else if (steps.length > 0) steps[steps.length - 1]?.push(line);
  }
  return steps.map(step => step.join('\n'));
}

/**
 * @param {string} step
 */
function sparsePathsInStep(step) {
  const lists = sparseCheckoutLists(step);
  return lists.length === 0 ? null : (lists[0] ?? []);
}

/**
 * @param {string} step
 */
export function checkoutPath(step) {
  const match = step.match(/^\s+path:\s*['"]?([^'"\s]+)['"]?\s*$/m);
  return match?.[1]?.replace(/\/$/, '') ?? '';
}

/**
 * @param {string} workflow
 */
export function splitJobs(workflow) {
  const lines = workflow.split('\n');
  const jobsAt = lines.findIndex(line => line === 'jobs:');
  if (jobsAt === -1) return [];
  /** @type {{ name: string, text: string }[]} */
  const jobs = [];
  /** @type {string[] | null} */
  let current = null;
  /** @type {string} */
  let name = '';
  for (let index = jobsAt + 1; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    const job = line.match(/^ {2}([A-Za-z0-9_-]+):\s*(?:#.*)?$/);
    if (job) {
      if (current) jobs.push({ name, text: current.join('\n') });
      name = job[1] ?? '';
      current = [];
      continue;
    }
    current?.push(line);
  }
  if (current) jobs.push({ name, text: current.join('\n') });
  return jobs;
}

/**
 * Scripts a step's local action (and the local actions it uses) execute. A
 * step guarded by hashFiles() on its own action may run without it, so it adds
 * nothing (JOV-17495: the stall guard's report-outcome step could not file its
 * repair issue because the checkout omitted the script the action runs).
 * @param {string} root
 * @param {string} step
 */
export function localActionScripts(root, step) {
  /** @type {string[]} */
  const scripts = [];
  for (const match of step.matchAll(LOCAL_USES)) {
    const action = normalizeSparse(match[1] ?? '');
    if (!action || new RegExp(`hashFiles\\(\\s*['"]${action}`).test(step))
      continue;
    /** @type {Set<string>} */
    const roots = new Set();
    addAction(root, roots, action);
    for (const path of roots) {
      if (/\.(?:mjs|cjs|js|ts|mts|py|sh)$/.test(path)) scripts.push(path);
    }
  }
  return scripts;
}

/**
 * @param {string} root
 * @param {string} workflowName
 * @param {string} workflow
 */
function workflowSparseImportGaps(root, workflowName, workflow) {
  /** @type {string[]} */
  const gaps = [];
  for (const job of splitJobs(workflow)) {
    const steps = jobSteps(job.text);
    /** @type {{ prefix: string, paths: string[], full: boolean }[]} */
    const checkouts = [];
    /** @type {string[]} */
    const runBodies = [];
    /** @type {string[]} */
    const actionScripts = [];
    for (const step of steps) {
      const sparse = sparsePathsInStep(step);
      if (sparse) {
        checkouts.push({
          prefix: checkoutPath(step),
          paths: sparse,
          full: false,
        });
      } else if (/uses:\s*actions\/checkout@/.test(step)) {
        checkouts.push({ prefix: checkoutPath(step), paths: [], full: true });
      }
      actionScripts.push(...localActionScripts(root, step));
      const run = step.match(/\n {8}run:\s*(?:\|\s*)?\n([\s\S]*)$/);
      const inline = step.match(/\n {8}run:\s*(\S.*?)\s*$/);
      if (run) runBodies.push(run[1] ?? '');
      else if (inline) runBodies.push(inline[1] ?? '');
    }
    const sparseCheckouts = checkouts.filter(checkout => !checkout.full);
    if (sparseCheckouts.length === 0) continue;
    const runText = runBodies.join('\n');
    for (const checkout of sparseCheckouts) {
      /** @type {string[]} */
      const roots = [];
      const prefix = checkout.prefix;
      for (const executed of [
        ...executedScriptPaths(runText),
        ...inlinePythonModules(runText, root),
        ...actionScripts,
      ]) {
        if (prefix) {
          if (executed === prefix || executed.startsWith(`${prefix}/`)) {
            roots.push(executed.slice(prefix.length + 1));
          }
          continue;
        }
        const ownedByOther = checkouts.some(
          other =>
            other.prefix &&
            (executed === other.prefix ||
              executed.startsWith(`${other.prefix}/`))
        );
        if (!ownedByOther) roots.push(executed);
      }
      gaps.push(
        ...sparseImportGaps(
          root,
          checkout.paths,
          `${workflowName} ${job.name}`,
          roots
        )
      );
    }
  }
  return gaps;
}

/**
 * @param {string} root
 */
export function repositorySparseImportGaps(root) {
  const workflows = readdirSync(join(root, '.github/workflows')).filter(name =>
    name.endsWith('.yml')
  );
  /** @type {string[]} */
  const gaps = [];
  for (const name of workflows) {
    const workflow = readFileSync(
      join(root, '.github/workflows', name),
      'utf8'
    );
    gaps.push(...workflowSparseImportGaps(root, name, workflow));
  }
  return gaps.sort();
}

const MARKER = /^\s*#\s*sparse-closure:(.*)$/;

export const LOCAL_USES =
  /^\s*(?:-\s+)?uses:\s*['"]?\.\/([^'"\s@]+)['"]?\s*(?:#.*)?$/gm;

/**
 * Every `sparse-checkout:` key in a workflow, located by line so a generated
 * list can be rewritten in place.
 * @param {string} workflow
 */
export function sparseCheckoutSites(workflow) {
  const lines = workflow.split('\n');
  const jobsAt = lines.findIndex(line => line === 'jobs:');
  /** @type {{ job: string, keyLine: number, endLine: number, indent: string, marker: string[] | null, paths: string[], inline: boolean }[]} */
  const sites = [];
  let job = '';
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index] ?? '';
    const jobMatch =
      jobsAt !== -1 && index > jobsAt
        ? line.match(/^ {2}([A-Za-z0-9_-]+):\s*(?:#.*)?$/)
        : null;
    if (jobMatch) job = jobMatch[1] ?? '';
    const key = line.match(/^(\s+)sparse-checkout:\s*(.*?)\s*$/);
    if (!key) continue;
    const indent = key[1] ?? '';
    const value = key[2] ?? '';
    const markerMatch = (lines[index - 1] ?? '').match(MARKER);
    const marker = markerMatch
      ? (markerMatch[1] ?? '').trim().split(/\s+/).filter(Boolean)
      : null;
    if (value !== '|' && value !== '') {
      sites.push({
        job,
        keyLine: index,
        endLine: index,
        indent,
        marker,
        paths: [value.replace(/^['"]|['"]$/g, '')],
        inline: true,
      });
      continue;
    }
    /** @type {string[]} */
    const paths = [];
    let endLine = index;
    for (let cursor = index + 1; cursor < lines.length; cursor += 1) {
      const next = lines[cursor] ?? '';
      if (next.trim() === '') continue;
      const item = next.match(/^(\s+)(\S.*)$/);
      if (!item || (item[1] ?? '').length <= indent.length) break;
      paths.push((item[2] ?? '').trim());
      endLine = cursor;
    }
    sites.push({
      job,
      keyLine: index,
      endLine,
      indent,
      marker,
      paths,
      inline: false,
    });
  }
  return sites;
}

/**
 * Steps of one job with their first line in the workflow.
 * @param {string[]} lines
 * @param {string} jobName
 */
export function jobStepBlocks(lines, jobName) {
  const jobsAt = lines.findIndex(line => line === 'jobs:');
  /** @type {{ start: number, text: string }[]} */
  const steps = [];
  let inJob = false;
  for (
    let index = jobsAt + 1;
    jobsAt !== -1 && index < lines.length;
    index += 1
  ) {
    const line = lines[index] ?? '';
    const jobMatch = line.match(/^ {2}([A-Za-z0-9_-]+):\s*(?:#.*)?$/);
    if (jobMatch) {
      if (inJob) break;
      inJob = jobMatch[1] === jobName;
      continue;
    }
    if (!inJob) continue;
    if (/^ {6}- /.test(line)) steps.push({ start: index, text: line });
    else if (steps.length > 0) {
      const last = steps[steps.length - 1];
      if (last) last.text += `\n${line}`;
    }
  }
  return steps;
}

/** @param {string} step */
export function runBody(step) {
  const block = step.match(/(?:^ {6}- |\n {8})run:\s*[|>]-?\s*\n([\s\S]*)$/);
  if (block) return block[1] ?? '';
  const inline = step.match(/(?:^ {6}- |\n {8})run:\s*(\S.*?)\s*$/m);
  return inline?.[1] ?? '';
}

/** @param {string} step */
export function isCheckout(step) {
  return /uses:\s*actions\/checkout@/.test(step);
}

/**
 * @param {string} path
 * @param {string} prefix
 */
export function underPrefix(path, prefix) {
  return path === prefix || path.startsWith(`${prefix}/`);
}

/**
 * A local action, the scripts it runs and the local actions it uses.
 * @param {string} root
 * @param {Set<string>} roots
 * @param {string} action
 */
function addAction(root, roots, action) {
  if (roots.has(action)) return;
  roots.add(action);
  for (const name of ['action.yml', 'action.yaml']) {
    const file = join(root, action, name);
    if (!existsSync(file)) continue;
    const text = readFileSync(file, 'utf8');
    for (const script of executedScriptPaths(text)) {
      roots.add(normalizeSparse(script));
    }
    for (const match of text.matchAll(LOCAL_USES)) {
      addAction(root, roots, normalizeSparse(match[1] ?? ''));
    }
  }
}

/**
 * Executed scripts and local actions a job takes from one checkout.
 * @param {string} root
 * @param {string} workflow
 * @param {string} jobName
 * @param {number} keyLine
 */
function checkoutRoots(root, workflow, jobName, keyLine) {
  const lines = workflow.split('\n');
  const steps = jobStepBlocks(lines, jobName);
  const prefixes = steps
    .filter(step => isCheckout(step.text))
    .map(step => checkoutPath(step.text))
    .filter(Boolean);
  const own = steps.find(
    (step, index) =>
      step.start <= keyLine && (steps[index + 1]?.start ?? Infinity) > keyLine
  );
  const prefix = own ? checkoutPath(own.text) : '';
  /** @param {string} path */
  const mine = path => {
    if (prefix) return underPrefix(path, prefix);
    return !prefixes.some(other => underPrefix(path, other));
  };
  /** @param {string} path */
  const strip = path => (prefix ? path.slice(prefix.length + 1) : path);
  /** @type {Set<string>} */
  const roots = new Set();
  for (const step of steps) {
    for (const match of step.text.matchAll(LOCAL_USES)) {
      const used = normalizeSparse(match[1] ?? '');
      if (!mine(used)) continue;
      addAction(root, roots, strip(used));
    }
    const run = runBody(step.text);
    for (const executed of [
      ...executedScriptPaths(run),
      ...inlinePythonModules(run, root),
    ]) {
      const path = normalizeSparse(executed);
      if (mine(path)) roots.add(strip(path));
    }
  }
  return [...roots];
}

/**
 * @param {string} root
 * @param {string} workflow
 * @param {ReturnType<typeof sparseCheckoutSites>[number]} site
 */
export function generatedSparseList(root, workflow, site) {
  const seeds = [
    ...(site.marker ?? []),
    ...checkoutRoots(root, workflow, site.job, site.keyLine),
  ];
  return importClosure(root, seeds);
}

/**
 * Rewrites every marked sparse list to its generated closure.
 * @param {string} root
 * @param {string} workflow
 */
export function syncGeneratedSparseLists(root, workflow) {
  const lines = workflow.split('\n');
  /** @type {string[]} */
  const errors = [];
  const sites = sparseCheckoutSites(workflow)
    .filter(site => site.marker)
    .reverse();
  for (const site of sites) {
    const { paths, errors: siteErrors } = generatedSparseList(
      root,
      workflow,
      site
    );
    errors.push(...siteErrors.map(error => `${site.job}: ${error}`));
    const body = paths.map(path => `${site.indent}  ${path}`);
    lines.splice(
      site.keyLine,
      site.endLine - site.keyLine + 1,
      `${site.indent}sparse-checkout: |`,
      ...body
    );
  }
  return { text: lines.join('\n'), errors };
}

/** @param {string} root */
export function workflowFiles(root) {
  const dir = join(root, '.github/workflows');
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter(name => name.endsWith('.yml') || name.endsWith('.yaml'))
    .sort();
}

/**
 * Unmarked (hand-typed) sparse lists per workflow.
 * @param {string} root
 */
export function handWrittenSparseCounts(root) {
  /** @type {Record<string, number>} */
  const counts = {};
  for (const name of workflowFiles(root)) {
    const workflow = readFileSync(
      join(root, '.github/workflows', name),
      'utf8'
    );
    const count = sparseCheckoutSites(workflow).filter(
      site => !site.marker && !site.paths.some(path => path.includes('${{'))
    ).length;
    if (count > 0) counts[`.github/workflows/${name}`] = count;
  }
  return counts;
}
