// A new CODE_FLAGS key set to the literal false is not a rendered change
// (JOV-17901). Exempt that file only when the parsed merge-base and head
// objects differ solely by one or more such keys. Comments inside the object
// may come with them. Anything else, including an unreadable side, still needs
// a capture. Other files in the same pull request are not judged here.
//
// scripts/lib/release-flags.mjs drops leftover lines and overwrites duplicate
// keys, and it sits outside the visual router's import closure, so this
// module owns the comparison.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export const CODE_FLAGS_PATH = 'apps/web/lib/flags/code-flags.ts';

const DECLARATION = 'export const CODE_FLAGS';
const SHA = /^[0-9a-f]{40}$/u;
const FLAG_LINE = /^\s*([A-Z][A-Z0-9_]*)\s*:\s*(true|false)\s*,?\s*$/u;

function maskComments(source) {
  const mask = comment => comment.replace(/[^\n]/gu, ' ');
  // One left-to-right pass. A block-first pass treats `/*` inside `//` as a
  // block comment and can swallow the object's closing brace, or hide a flag.
  return source.replace(/\/\*[\s\S]*?\*\/|\/\/[^\n]*/gu, mask);
}

function objectSpan(source) {
  const masked = maskComments(source);
  const start = masked.indexOf(DECLARATION);
  if (start === -1) return null;
  const open = masked.indexOf('{', start);
  if (open === -1) return null;
  let depth = 0;
  for (let index = open; index < masked.length; index += 1) {
    const char = masked[index];
    if (char === '{') depth += 1;
    else if (char === '}') {
      depth -= 1;
      if (depth === 0) {
        return {
          interiorStart: open + 1,
          interiorEnd: index,
          masked,
        };
      }
    }
  }
  return null;
}

/**
 * @typedef {{
 *   ok: boolean,
 *   reason: string,
 *   flags: Map<string, boolean>,
 *   outside: string,
 * }} StrictCodeFlags
 */

/**
 * Fail closed unless every object line is a unique literal boolean key.
 * @param {string | null | undefined} source
 * @returns {StrictCodeFlags}
 */
export function strictCodeFlags(source) {
  /** @param {string} reason @returns {StrictCodeFlags} */
  const reject = reason => ({
    ok: false,
    reason,
    flags: new Map(),
    outside: '',
  });
  if (typeof source !== 'string' || source.length === 0) {
    return reject('unreadable');
  }
  const span = objectSpan(source);
  if (!span) return reject('unparseable');
  const flags = new Map();
  for (const line of span.masked
    .slice(span.interiorStart, span.interiorEnd)
    .split('\n')) {
    if (/^\s*$/u.test(line)) continue;
    if (/^\s*\.\.\./u.test(line)) return reject('spread');
    if (/\[[^\]]*\]\s*:/u.test(line)) return reject('computed-key');
    const entry = line.match(FLAG_LINE);
    if (!entry) return reject('unparseable');
    if (flags.has(entry[1])) return reject('duplicate-key');
    flags.set(entry[1], entry[2] === 'true');
  }
  return {
    ok: true,
    reason: '',
    flags,
    outside:
      source.slice(0, span.interiorStart) + source.slice(span.interiorEnd),
  };
}

/**
 * @param {{
 *   baseText?: string | null,
 *   headText?: string | null,
 *   mergeBaseReadable?: boolean,
 * }} [input]
 * @returns {{ exempt: boolean, reason: string, added?: string[] }}
 */
export function offFlagCaptureVerdict({
  baseText,
  headText,
  mergeBaseReadable = true,
} = {}) {
  if (mergeBaseReadable !== true) {
    return { exempt: false, reason: 'no-merge-base' };
  }
  const base = strictCodeFlags(baseText);
  const head = strictCodeFlags(headText);
  if (!base.ok) return { exempt: false, reason: base.reason };
  if (!head.ok) return { exempt: false, reason: head.reason };
  if (base.outside !== head.outside) {
    return { exempt: false, reason: 'outside-object' };
  }
  for (const [name, value] of base.flags) {
    if (!head.flags.has(name)) {
      return { exempt: false, reason: 'removed-or-renamed' };
    }
    if (head.flags.get(name) !== value) {
      return { exempt: false, reason: 'value-changed' };
    }
  }
  const added = [];
  let baseIndex = 0;
  const baseNames = [...base.flags.keys()];
  for (const [name, value] of head.flags) {
    if (baseIndex < baseNames.length && name === baseNames[baseIndex]) {
      baseIndex += 1;
      continue;
    }
    if (base.flags.has(name)) return { exempt: false, reason: 'reordered' };
    if (value !== false) {
      return { exempt: false, reason: 'new-flag-not-false' };
    }
    added.push(name);
  }
  if (baseIndex !== baseNames.length) {
    return { exempt: false, reason: 'removed-or-renamed' };
  }
  if (added.length === 0) return { exempt: false, reason: 'no-new-off-flag' };
  return { exempt: true, reason: 'new-off-flags', added };
}

/**
 * Read merge-base and head CODE_FLAGS. CI sets BASE_SHA to the live base tip
 * and MERGE_BASE_AVAILABLE before the router runs. A missing or unsafe side
 * is not a readable merge base.
 * @param {string} root
 * @param {NodeJS.ProcessEnv} [env]
 * @param {{
 *   exec?: (file: string, args: readonly string[], options: { cwd: string, encoding: 'utf8' }) => string,
 *   read?: (path: string, encoding: 'utf8') => string,
 * }} [io]
 */
export function readOffFlagSides(root, env = process.env, io = {}) {
  if (env.MERGE_BASE_AVAILABLE !== 'true') {
    return { mergeBaseReadable: false };
  }
  if (!SHA.test(env.BASE_SHA ?? '')) return { mergeBaseReadable: false };
  const exec = io.exec ?? execFileSync;
  const read = io.read ?? readFileSync;
  try {
    const mergeBase = String(
      exec('git', ['merge-base', env.BASE_SHA, 'HEAD'], {
        cwd: root,
        encoding: 'utf8',
      })
    ).trim();
    if (!SHA.test(mergeBase)) return { mergeBaseReadable: false };
    const baseText = String(
      exec('git', ['show', `${mergeBase}:${CODE_FLAGS_PATH}`], {
        cwd: root,
        encoding: 'utf8',
      })
    );
    const headText = read(join(root, CODE_FLAGS_PATH), 'utf8');
    return { baseText, headText, mergeBaseReadable: true };
  } catch {
    return { mergeBaseReadable: false };
  }
}

/**
 * Drop the flags file only when the verdict exempts it. Other paths stay.
 * @param {readonly string[]} files
 * @param {{
 *   root?: string | null,
 *   sides?: {
 *     baseText?: string | null,
 *     headText?: string | null,
 *     mergeBaseReadable?: boolean,
 *   } | null,
 *   env?: NodeJS.ProcessEnv,
 *   io?: {
 *     exec?: (file: string, args: readonly string[], options: { cwd: string, encoding: 'utf8' }) => string,
 *     read?: (path: string, encoding: 'utf8') => string,
 *   },
 * }} [options]
 */
export function exemptOffFlagFile(
  files,
  { root = null, sides = null, env = process.env, io } = {}
) {
  if (!files.includes(CODE_FLAGS_PATH)) return files;
  const input =
    sides ??
    (root ? readOffFlagSides(root, env, io) : { mergeBaseReadable: false });
  if (!offFlagCaptureVerdict(input).exempt) return files;
  return files.filter(file => file !== CODE_FLAGS_PATH);
}
