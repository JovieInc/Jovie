/**
 * Fail closed when retired MCP providers or banned agent-mode prose reappear in
 * lean agent instruction surfaces and developer MCP configs.
 */
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

export const RETIRED_MCP_NAMES = Object.freeze([
  'clerk',
  'enclave',
  'paper',
  'hyperagent',
]);

export const INSTRUCTION_PATHS = Object.freeze([
  'AGENTS.md',
  'CLAUDE.md',
  'GEMINI.md',
]);

export const INSTRUCTION_GLOBS = Object.freeze([
  /^\.cursor\/rules\/[^/]+\.mdc?$/,
  /^docs\/agents\/[^/]+\.md$/,
]);

export const MCP_CONFIG_PATHS = Object.freeze([
  '.mcp.json',
  '.cursor/mcp.json',
]);

/** @type {readonly { id: string, re: RegExp, note: string }[]} */
export const BANNED_INSTRUCTION_PHRASES = Object.freeze([
  {
    id: 'pen-required',
    re: /\bPen\b[^.\n]{0,80}\brequired\b/i,
    note: 'Pen must not be described as a required step',
  },
  {
    id: 'composer-fast',
    re: /\bComposer\s+Fast\b/i,
    note: 'Composer Fast is not an allowed agent mode',
  },
  {
    id: 'auto-mode',
    re: /\bAuto\s+mode\b/i,
    note: 'Auto mode is not an allowed agent mode',
  },
]);

const RETIRED_PATTERNS = RETIRED_MCP_NAMES.map(name => ({
  name,
  re: new RegExp(`\\b${name}\\b`, 'i'),
}));

/**
 * @param {string} rel
 * @param {string} text
 * @returns {{ file: string, rule: string, match: string, line: number }[]}
 */
export function scanInstructionText(rel, text) {
  const hits = [];
  const lines = text.split('\n');
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i];
    for (const { name, re } of RETIRED_PATTERNS) {
      const m = line.match(re);
      if (m) {
        hits.push({
          file: rel,
          rule: `retired-mcp:${name}`,
          match: m[0],
          line: i + 1,
        });
      }
    }
    for (const phrase of BANNED_INSTRUCTION_PHRASES) {
      const m = line.match(phrase.re);
      if (m) {
        hits.push({
          file: rel,
          rule: phrase.id,
          match: m[0],
          line: i + 1,
        });
      }
    }
  }
  return hits;
}

/**
 * @param {unknown} value
 * @param {{ file: string, rule: string, match: string, line: number }[]} hits
 */
function visitJson(value, hits, rel) {
  if (typeof value === 'string') {
    for (const { name, re } of RETIRED_PATTERNS) {
      if (re.test(value)) {
        hits.push({
          file: rel,
          rule: `retired-mcp:${name}`,
          match: value.slice(0, 120),
          line: 0,
        });
      }
    }
    return;
  }
  if (Array.isArray(value)) {
    for (const item of value) visitJson(item, hits, rel);
    return;
  }
  if (value && typeof value === 'object') {
    for (const [key, child] of Object.entries(value)) {
      for (const { name, re } of RETIRED_PATTERNS) {
        if (re.test(key)) {
          hits.push({
            file: rel,
            rule: `retired-mcp:${name}`,
            match: key,
            line: 0,
          });
        }
      }
      visitJson(child, hits, rel);
    }
  }
}

/**
 * @param {string} rel
 * @param {string} text
 * @returns {{ file: string, rule: string, match: string, line: number }[]}
 */
export function scanMcpConfigText(rel, text) {
  /** @type {ReturnType<typeof scanInstructionText>} */
  const hits = [];
  try {
    visitJson(JSON.parse(text), hits, rel);
  } catch {
    hits.push({
      file: rel,
      rule: 'mcp-config-parse',
      match: 'invalid JSON',
      line: 1,
    });
  }
  return hits;
}

/**
 * @param {string} root
 * @param {string} dirRel
 * @param {RegExp} nameRe
 * @param {(rel: string, text: string) => void} onFile
 * @param {(rel: string) => boolean} includeFile
 */
function readFlatDir(root, dirRel, nameRe, onFile, includeFile) {
  const absDir = join(root, dirRel);
  if (!existsSync(absDir)) return;
  for (const name of readdirSync(absDir)) {
    const rel = `${dirRel}/${name}`;
    const abs = join(root, rel);
    if (!statSync(abs).isFile() || !nameRe.test(name) || !includeFile(rel)) {
      continue;
    }
    onFile(rel, readFileSync(abs, 'utf8'));
  }
}

/**
 * @param {string} root
 * @param {(rel: string) => boolean} [includeFile]
 * @returns {{ ok: boolean, hits: ReturnType<typeof scanInstructionText> }}
 */
export function evaluateRetiredMcpGuard(root, includeFile = () => true) {
  /** @type {ReturnType<typeof scanInstructionText>} */
  const hits = [];

  for (const file of INSTRUCTION_PATHS) {
    const abs = join(root, file);
    if (!existsSync(abs) || !includeFile(file)) continue;
    hits.push(...scanInstructionText(file, readFileSync(abs, 'utf8')));
  }

  const onInstruction = (rel, text) => {
    if (INSTRUCTION_GLOBS.some(re => re.test(rel))) {
      hits.push(...scanInstructionText(rel, text));
    }
  };

  readFlatDir(root, 'docs/agents', /\.md$/, onInstruction, includeFile);
  readFlatDir(root, '.cursor/rules', /\.mdc?$/, onInstruction, includeFile);

  for (const file of MCP_CONFIG_PATHS) {
    const abs = join(root, file);
    if (!existsSync(abs) || !includeFile(file)) continue;
    hits.push(...scanMcpConfigText(file, readFileSync(abs, 'utf8')));
  }

  const seen = new Set();
  const deduped = hits.filter(hit => {
    const key = `${hit.file}:${hit.rule}:${hit.line}:${hit.match}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });

  return { ok: deduped.length === 0, hits: deduped };
}

export function formatRetiredMcpErrors(hits) {
  return hits.map(
    hit =>
      `${hit.file}${hit.line ? `:${hit.line}` : ''}: ${hit.rule} (${hit.match})`
  );
}

if (
  process.argv[1] &&
  import.meta.url === pathToFileURL(resolve(process.argv[1])).href
) {
  const result = evaluateRetiredMcpGuard(process.cwd());
  if (!result.ok) {
    for (const error of formatRetiredMcpErrors(result.hits)) {
      console.error(`::error::${error}`);
    }
  }
  console.log(JSON.stringify(result, null, 2));
  process.exitCode = result.ok ? 0 : 1;
}
