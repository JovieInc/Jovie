/**
 * Import closure of repo scripts for sparse checkouts (JOV-17472): which
 * local files a script loads, and whether a sparse list holds all of them.
 * Workflow parsing lives in workflow-sparse-checkout.mjs.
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
