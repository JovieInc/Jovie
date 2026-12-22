// A new CODE_FLAGS key set to the literal false is not a rendered change
// (JOV-17901). Exempt that file only when the parsed merge-base and head
// objects differ solely by one or more such keys. Comments inside the object
// may come with them. Anything else, including an unreadable side, still needs
// a capture. Other files in the same pull request are not judged here.
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import {
  CODE_FLAGS_PATH,
  parseBooleanObject,
} from '../../scripts/lib/release-flags.mjs';

export { CODE_FLAGS_PATH };

const DECLARATION = 'export const CODE_FLAGS';
const SHA = /^[0-9a-f]{40}$/u;
const FLAG_LINE = /^\s*([A-Z][A-Z0-9_]*)\s*:\s*(true|false)\s*,?\s*$/u;

function maskComments(source) {
  const mask = comment => comment.replace(/[^\n]/gu, ' ');
  return source
    .replace(/\/\*[\s\S]*?\*\//gu, mask)
    .replace(/\/\/[^\n]*/gu, mask);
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

/** Fail closed unless every object line is a unique literal boolean key. */
export function strictCodeFlags(source) {
  if (typeof source !== 'string' || source.length === 0) {
    return { ok: false, reason: 'unreadable' };
  }
  let parsed;
  try {
    parsed = parseBooleanObject(source, DECLARATION);
  } catch {
    return { ok: false, reason: 'unparseable' };
  }
  if (parsed.spreads.length > 0) return { ok: false, reason: 'spread' };
  const span = objectSpan(source);
  if (!span) return { ok: false, reason: 'unparseable' };
  const flags = new Map();
  for (const line of span.masked
    .slice(span.interiorStart, span.interiorEnd)
    .split('\n')) {
    if (/^\s*$/u.test(line)) continue;
    if (/^\s*\.\.\./u.test(line)) return { ok: false, reason: 'spread' };
    if (/\[[^\]]*\]\s*:/u.test(line)) {
      return { ok: false, reason: 'computed-key' };
    }
    const entry = line.match(FLAG_LINE);
    if (!entry) return { ok: false, reason: 'unparseable' };
    if (flags.has(entry[1])) return { ok: false, reason: 'duplicate-key' };
    flags.set(entry[1], entry[2] === 'true');
  }
  if (flags.size !== parsed.flags.size) {
    return { ok: false, reason: 'unparseable' };
  }
  for (const [name, value] of flags) {
    if (parsed.flags.get(name) !== value) {
      return { ok: false, reason: 'unparseable' };
    }
  }
  return {
    ok: true,
    flags,
    outside:
      source.slice(0, span.interiorStart) + source.slice(span.interiorEnd),
  };
}

/**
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

/** Drop the flags file only when the verdict exempts it. Other paths stay. */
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
