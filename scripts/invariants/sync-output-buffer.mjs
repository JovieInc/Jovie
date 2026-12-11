import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = fileURLToPath(new URL('../../', import.meta.url));
const BASELINE = join(
  ROOT,
  'scripts/invariants/sync-output-buffer.baseline.json'
);
const SOURCE = /\.(?:c|m)?js$/u;
const COMMAND = /\b(?:git[\s\S]{0,80}(?:ls-files|log)|rg|find)\b/iu;

function sourceFiles(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    if (entry.name === 'node_modules' || entry.name === '.git') continue;
    const path = join(dir, entry.name);
    if (entry.isDirectory()) sourceFiles(path, out);
    else if (SOURCE.test(entry.name)) out.push(path);
  }
  return out;
}

function calls(source, file) {
  const issues = [];
  const lines = source.split(/\r?\n/u);
  const aliases = new Map();
  for (const match of source.matchAll(
    /import\s*\{([^}]+)\}\s*from\s*['"]node:child_process['"]/gu
  )) {
    for (const item of match[1].split(',')) {
      const [original, alias] = item.trim().split(/\s+as\s+/u);
      if (['execFileSync', 'spawnSync'].includes(original))
        aliases.set(alias || original, original);
    }
  }
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index];
    const direct = /\b([A-Za-z_$][\w$]*)\s*\(/gu;
    for (const match of line.matchAll(direct)) {
      const original = aliases.get(match[1]);
      if (!original) continue;
      const start =
        lines.slice(0, index).reduce((sum, part) => sum + part.length + 1, 0) +
        match.index +
        match[0].length;
      let depth = 1;
      let end = start;
      while (end < source.length && depth > 0) {
        if (source[end] === '(') depth += 1;
        if (source[end] === ')') depth -= 1;
        end += 1;
      }
      const fragment = source.slice(start, end);
      if (!COMMAND.test(fragment)) continue;
      if (/maxBuffer\s*:/u.test(fragment)) continue;
      issues.push(`${file}:${index + 1}:${original}`);
    }
  }
  return issues;
}

export function inspectFiles(files) {
  return files.flatMap(({ path, source }) => calls(source, path)).sort();
}

export function validateSyncOutputBuffer(root = ROOT, baselinePath = BASELINE) {
  const current = inspectFiles(
    sourceFiles(join(root, 'scripts')).map(path => ({
      path: relative(root, path).replaceAll('\\', '/'),
      source: readFileSync(path, 'utf8'),
    }))
  );
  const allowed = JSON.parse(readFileSync(baselinePath, 'utf8')).sites;
  const unexpected = current.filter(site => !allowed.includes(site));
  const removed = allowed.filter(site => !current.includes(site));
  return { current, unexpected, removed };
}

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const result = validateSyncOutputBuffer();
  for (const site of result.unexpected)
    console.error(`unbounded-sync-output: ${site}`);
  if (result.removed.length)
    console.log(`sync-output-baseline-shrink: ${result.removed.length}`);
  if (result.unexpected.length) process.exitCode = 1;
}
