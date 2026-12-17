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
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';

const SCRIPT_EXT = new Set([
  '.mjs',
  '.js',
  '.cjs',
  '.mts',
  '.cts',
  '.ts',
  '.tsx',
  '.sh',
  '.py',
]);

/**
 * scanned-paths.mjs calls latencyAllowlistEntries() while the module
 * initializes, outside try/catch. The JSON is not an import, and omitting
 * it turns a successful module load into ENOENT.
 * @type {Record<string, readonly string[]>}
 */
const MODULE_INIT_FILES = {
  'scripts/invariants/scanned-paths.mjs': [
    'scripts/invariants/latency-sensitive-execution-allowlist.json',
  ],
};

/**
 * @param {string} source
 */
function stripComments(source) {
  let out = '';
  let state = 'code';
  for (let index = 0; index < source.length; index += 1) {
    const char = source[index] ?? '';
    const next = source[index + 1] ?? '';
    if (state === 'code') {
      if (char === '/' && next === '/') {
        state = 'line';
        index += 1;
        continue;
      }
      if (char === '/' && next === '*') {
        state = 'block';
        index += 1;
        continue;
      }
      if (char === "'" || char === '"' || char === '`') {
        state = char;
        out += char;
        continue;
      }
      out += char;
      continue;
    }
    if (state === 'line') {
      if (char === '\n') {
        state = 'code';
        out += char;
      }
      continue;
    }
    if (state === 'block') {
      if (char === '*' && next === '/') {
        state = 'code';
        index += 1;
        continue;
      }
      if (char === '\n') out += char;
      continue;
    }
    out += char;
    if (char === '\\') {
      out += next;
      index += 1;
      continue;
    }
    if (char === state) state = 'code';
  }
  return out;
}

/**
 * @param {string} code
 * @param {number} index
 */
function insideTry(code, index) {
  /** @type {number[]} */
  const tryBrace = [];
  let brace = 0;
  let state = 'code';
  for (let cursor = 0; cursor < index; cursor += 1) {
    const char = code[cursor] ?? '';
    if (state === 'code') {
      if (char === "'" || char === '"' || char === '`') {
        state = char;
        continue;
      }
      if (code.startsWith('try', cursor) && boundaryBefore(code, cursor)) {
        let look = cursor + 3;
        while (look < index && /\s/.test(code[look] ?? '')) look += 1;
        if ((code[look] ?? '') === '{') tryBrace.push(brace);
      }
      if (char === '{') brace += 1;
      if (char === '}') {
        brace -= 1;
        while (
          tryBrace.length > 0 &&
          (tryBrace[tryBrace.length - 1] ?? 0) >= brace
        ) {
          tryBrace.pop();
        }
      }
      continue;
    }
    if (char === '\\') {
      cursor += 1;
      continue;
    }
    if (char === state) state = 'code';
  }
  return tryBrace.length > 0;
}

/**
 * @param {string} code
 * @param {number} index
 */
function boundaryBefore(code, index) {
  if (index === 0) return true;
  return /\W/.test(code[index - 1] ?? '');
}

/**
 * @param {string} source
 * @param {string} extension
 */
export function localSpecifiers(source, extension) {
  const code = stripComments(source);
  /** @type {{ spec: string, guarded: boolean }[]} */
  const specs = [];
  if (extension === '.sh') {
    for (const match of code.matchAll(
      /(?:^|\n)\s*(?:source|\.)\s+['"]?(\.[^'"\s]+)/g
    )) {
      specs.push({ spec: match[1] ?? '', guarded: false });
    }
    return specs;
  }
  if (extension === '.py') {
    return pythonSpecifiers(code);
  }
  for (const pattern of [
    /\bfrom\s+['"](\.[^'"]+)['"]/g,
    /\bimport\s+['"](\.[^'"]+)['"]/g,
    /\brequire\(\s*['"](\.[^'"]+)['"]\s*\)/g,
  ]) {
    for (const match of code.matchAll(pattern)) {
      specs.push({ spec: match[1] ?? '', guarded: false });
    }
  }
  for (const match of code.matchAll(/\bimport\(\s*['"](\.[^'"]+)['"]\s*\)/g)) {
    const spec = match[1] ?? '';
    specs.push({
      spec,
      guarded: insideTry(code, match.index ?? 0),
    });
  }
  return specs;
}

/**
 * @param {string} code
 */
function pythonSpecifiers(code) {
  /** @type {{ spec: string, guarded: boolean }[]} */
  const specs = [];
  /** @type {string[]} */
  const inserts = ['.'];
  for (const match of code.matchAll(
    /sys\.path\.insert\(\s*\d+\s*,\s*(?:['"]([^'"]+)['"]|str\(\s*Path\(__file__\)\.resolve\(\)\.parent(?:\s*\/\s*['"]([^'"]+)['"])?\s*\))/g
  )) {
    if (match[1]) inserts.push(match[1]);
    else inserts.push(match[2] ? `./${match[2]}` : '.');
  }
  for (const match of code.matchAll(
    /^(?:import|from)\s+([A-Za-z_][A-Za-z0-9_]*)\b/gm
  )) {
    const name = match[1] ?? '';
    for (const insert of inserts) {
      const spec = insert === '.' ? `./${name}.py` : `${insert}/${name}.py`;
      specs.push({ spec, guarded: false });
    }
  }
  return specs;
}

/**
 * @param {string} root
 * @param {string} fromRel
 * @param {string} spec
 */
export function resolveSpecifier(root, fromRel, spec) {
  const base = spec.startsWith('.')
    ? resolve(root, dirname(fromRel), spec)
    : resolve(root, spec);
  const candidates = [
    base,
    `${base}.mjs`,
    `${base}.js`,
    `${base}.cjs`,
    `${base}.ts`,
    `${base}.py`,
    `${base}.json`,
    join(base, 'index.mjs'),
    join(base, 'index.js'),
  ];
  return candidates.find(candidate => {
    if (!existsSync(candidate)) return false;
    return statSync(candidate).isFile();
  });
}

/** @param {string} path */
export function extensionOf(path) {
  const dot = path.lastIndexOf('.');
  return dot === -1 ? '' : path.slice(dot);
}

/** @param {string} entry */
export function normalizeSparse(entry) {
  return entry.replace(/^\//, '').replace(/\/$/, '').replace(/^\.\//, '');
}

/**
 * @param {string} root
 * @param {readonly string[]} sparsePaths
 * @param {string} rel
 */
export function sparseCovers(root, sparsePaths, rel) {
  const norm = rel.replace(/\\/g, '/').replace(/^\.\//, '');
  for (const entry of sparsePaths) {
    const path = normalizeSparse(entry);
    if (norm === path) return true;
    const absolute = join(root, path);
    if (
      existsSync(absolute) &&
      statSync(absolute).isDirectory() &&
      (norm === path || norm.startsWith(`${path}/`))
    ) {
      return true;
    }
  }
  return false;
}

/**
 * @param {string} root
 * @param {readonly string[]} sparsePaths
 */
export function coveredScripts(root, sparsePaths) {
  /** @type {string[]} */
  const scripts = [];
  for (const entry of sparsePaths) {
    const path = normalizeSparse(entry);
    const absolute = join(root, path);
    if (!existsSync(absolute)) continue;
    if (statSync(absolute).isDirectory()) {
      const stack = [absolute];
      while (stack.length > 0) {
        const dir = stack.pop();
        if (!dir) continue;
        for (const name of readdirSync(dir)) {
          if (name === 'node_modules' || name === '__tests__') continue;
          const child = join(dir, name);
          if (statSync(child).isDirectory()) stack.push(child);
          else if (SCRIPT_EXT.has(extensionOf(name))) {
            scripts.push(relative(root, child).replace(/\\/g, '/'));
          }
        }
      }
      continue;
    }
    if (SCRIPT_EXT.has(extensionOf(path))) scripts.push(path);
  }
  return scripts;
}

/**
 * @param {string} root
 * @param {readonly string[]} sparsePaths
 * @param {string} label
 * @param {readonly string[]} [extraRoots]
 */
export function sparseImportGaps(root, sparsePaths, label, extraRoots = []) {
  /** @type {string[]} */
  const gaps = [];
  /** @type {string[]} */
  const pending = [
    ...sparsePaths
      .map(normalizeSparse)
      .filter(path => SCRIPT_EXT.has(extensionOf(path))),
    ...extraRoots,
  ];
  const seen = new Set();
  while (pending.length > 0) {
    const rel = pending.pop();
    if (!rel || seen.has(rel)) continue;
    seen.add(rel);
    if (!sparseCovers(root, sparsePaths, rel)) {
      gaps.push(
        extraRoots.includes(rel)
          ? `${label}: ${rel} is executed but not sparse-checked out`
          : `${label}: ${rel} is imported but not sparse-checked out`
      );
      continue;
    }
    const absolute = join(root, rel);
    if (!existsSync(absolute) || !statSync(absolute).isFile()) continue;
    const extension = extensionOf(rel);
    if (!SCRIPT_EXT.has(extension)) continue;
    const source = readFileSync(absolute, 'utf8');
    for (const { spec, guarded } of localSpecifiers(source, extension)) {
      if (!spec || guarded) continue;
      const resolved = resolveSpecifier(root, rel, spec);
      if (!resolved) {
        if (extension !== '.py') {
          gaps.push(`${label}: ${rel} imports ${spec}, which does not resolve`);
        }
        continue;
      }
      const child = relative(root, resolved).replace(/\\/g, '/');
      if (!sparseCovers(root, sparsePaths, child)) {
        gaps.push(
          `${label}: ${rel} imports ${child}, which is not in the sparse-checkout`
        );
        continue;
      }
      if (SCRIPT_EXT.has(extensionOf(child))) pending.push(child);
    }
    for (const required of MODULE_INIT_FILES[rel] ?? []) {
      if (!sparseCovers(root, sparsePaths, required)) {
        gaps.push(
          `${label}: ${rel} reads ${required} while initializing, which is not in the sparse-checkout`
        );
      }
    }
  }
  return gaps;
}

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
 * @param {string} text
 */
export function executedScriptPaths(text) {
  /** @type {string[]} */
  const paths = [];
  for (const match of text.matchAll(
    /(?:^|[\s;&|`(])(?:node|bash|sh|python3|python)(?:\s+(?:--import\s+\S+|-{1,2}[A-Za-z][\w-]*(?:=\S+)?))*\s+['"]?([A-Za-z0-9_./-]+\.(?:mjs|js|cjs|mts|ts|sh|py))\b/g
  )) {
    paths.push(match[1] ?? '');
  }
  return paths.filter(Boolean);
}

/**
 * Inline Python that inserts a repo directory and imports a module from it.
 * @param {string} text
 * @param {string} root
 */
export function inlinePythonModules(text, root) {
  /** @type {string[]} */
  const modules = [];
  const code = stripComments(text);
  /** @type {string[]} */
  const inserts = [];
  for (const match of code.matchAll(
    /sys\.path\.insert\(\s*\d+\s*,\s*['"]([^'"]+)['"]\s*\)/g
  )) {
    inserts.push(match[1] ?? '');
  }
  if (inserts.length === 0) return modules;
  for (const match of code.matchAll(
    /^(?:import|from)\s+([A-Za-z_][A-Za-z0-9_]*)\b/gm
  )) {
    const name = match[1] ?? '';
    for (const insert of inserts) {
      const rel = `${insert.replace(/\/$/, '')}/${name}.py`;
      if (existsSync(join(root, rel))) modules.push(rel);
    }
  }
  return modules;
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
const LOCAL_USES =
  /^\s*(?:-\s+)?uses:\s*['"]?\.\/([^'"\s@]+)['"]?\s*(?:#.*)?$/gm;
const HEAD_CHECKOUT_EXCEPTION = /#\s*head-checkout-exception:\s*\S/;
const UNTRUSTED_REF =
  /github\.event\.(?:workflow_run\.head_(?:sha|branch)|pull_request\.head\.(?:sha|ref)|workflow_run\.pull_requests)/;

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
function jobStepBlocks(lines, jobName) {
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
function runBody(step) {
  const block = step.match(/(?:^ {6}- |\n {8})run:\s*[|>]-?\s*\n([\s\S]*)$/);
  if (block) return block[1] ?? '';
  const inline = step.match(/(?:^ {6}- |\n {8})run:\s*(\S.*?)\s*$/m);
  return inline?.[1] ?? '';
}

/** @param {string} step */
function isCheckout(step) {
  return /uses:\s*actions\/checkout@/.test(step);
}

/**
 * @param {string} path
 * @param {string} prefix
 */
function underPrefix(path, prefix) {
  return path === prefix || path.startsWith(`${prefix}/`);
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
      const action = strip(used);
      roots.add(action);
      for (const name of ['action.yml', 'action.yaml']) {
        const file = join(root, action, name);
        if (!existsSync(file)) continue;
        for (const script of executedScriptPaths(readFileSync(file, 'utf8'))) {
          roots.add(normalizeSparse(script));
        }
      }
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
 * The generated sparse list: marker roots, the job's local actions and
 * executed scripts, and every local file those scripts import.
 * @param {string} root
 * @param {readonly string[]} seeds
 */
export function importClosure(root, seeds) {
  /** @type {Set<string>} */
  const files = new Set();
  /** @type {string[]} */
  const errors = [];
  const pending = seeds.map(normalizeSparse);
  while (pending.length > 0) {
    const rel = pending.pop();
    if (!rel || files.has(rel)) continue;
    const absolute = join(root, rel);
    if (!existsSync(absolute)) {
      errors.push(`${rel} does not exist`);
      continue;
    }
    files.add(rel);
    const scripts = statSync(absolute).isDirectory()
      ? coveredScripts(root, [rel])
      : SCRIPT_EXT.has(extensionOf(rel))
        ? [rel]
        : [];
    for (const script of scripts) {
      const source = readFileSync(join(root, script), 'utf8');
      for (const { spec, guarded } of localSpecifiers(
        source,
        extensionOf(script)
      )) {
        if (!spec || guarded) continue;
        const resolved = resolveSpecifier(root, script, spec);
        if (!resolved) {
          if (extensionOf(script) !== '.py') {
            errors.push(`${script} imports ${spec}, which does not resolve`);
          }
          continue;
        }
        pending.push(relative(root, resolved).replace(/\\/g, '/'));
      }
      for (const required of MODULE_INIT_FILES[script] ?? []) {
        pending.push(required);
      }
    }
  }
  const sorted = [...files].sort();
  const dirs = sorted.filter(path => statSync(join(root, path)).isDirectory());
  return {
    paths: sorted.filter(
      path => !dirs.some(dir => dir !== path && path.startsWith(`${dir}/`))
    ),
    errors,
  };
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
  return readdirSync(join(root, '.github/workflows'))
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

/**
 * The `ref:` value of a checkout step, folded scalars included.
 * @param {string} step
 */
function checkoutRef(step) {
  const lines = step.split('\n');
  const at = lines.findIndex(line => /^\s+ref:/.test(line));
  if (at === -1) return '';
  const indent = (lines[at]?.match(/^\s*/)?.[0] ?? '').length;
  const value = [lines[at] ?? ''];
  for (const line of lines.slice(at + 1)) {
    if (line.trim() && (line.match(/^\s*/)?.[0] ?? '').length <= indent) break;
    value.push(line);
  }
  return value.join('\n');
}

/** @param {string} workflow */
function triggers(workflow) {
  const jobsAt = workflow.search(/^jobs:/m);
  return jobsAt === -1 ? workflow : workflow.slice(0, jobsAt);
}

/**
 * A workflow_run job that checks out the triggering run's head and then runs
 * a local action or repo script from that tree executes whatever the old PR
 * head had, so an action or helper added on main later is missing there.
 * Trusted code comes from main; PR content goes to its own `path:`. A job
 * that must execute the exact head it analyzes says why on that checkout with
 * `# head-checkout-exception: <reason>`.
 * @param {string} workflowName
 * @param {string} workflow
 */
export function untrustedHeadExecutions(workflowName, workflow) {
  if (!/^\s+workflow_run:/m.test(triggers(workflow))) return [];
  const lines = workflow.split('\n');
  /** @type {string[]} */
  const findings = [];
  for (const { name: job } of splitJobs(workflow)) {
    /** @type {Map<string, boolean>} */
    const untrusted = new Map();
    for (const step of jobStepBlocks(lines, job)) {
      if (isCheckout(step.text)) {
        untrusted.set(
          checkoutPath(step.text),
          UNTRUSTED_REF.test(checkoutRef(step.text)) &&
            !HEAD_CHECKOUT_EXCEPTION.test(step.text)
        );
        continue;
      }
      /** @type {string[]} */
      const executed = [
        ...[...step.text.matchAll(LOCAL_USES)].map(match => match[1] ?? ''),
        ...executedScriptPaths(runBody(step.text)),
      ].map(normalizeSparse);
      for (const path of executed) {
        const owner = [...untrusted.keys()]
          .filter(prefix => !prefix || underPrefix(path, prefix))
          .sort((a, b) => b.length - a.length)[0];
        if (owner === undefined || !untrusted.get(owner)) continue;
        findings.push(
          `${workflowName} ${job}: runs ${path} from a checkout of the triggering run's head (${owner || 'workspace root'}); check out trusted main for actions and scripts and read PR content into its own path`
        );
      }
    }
  }
  return findings;
}
