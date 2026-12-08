#!/usr/bin/env node
/**
 * Shrink-only ratchet: no keyboard shortcuts inside tooltips (JOV-17016).
 *
 *   node scripts/lint-tooltip-shortcut.mjs [--list] [--update]
 */
import { execFileSync } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const webRoot = join(here, '..');
const repoRoot = join(webRoot, '..', '..');
export const BASELINE_PATH = join(
  webRoot,
  'tooltip-shortcut-ratchet.baseline.json'
);

const SKIP_FILES = /\.(test|stories|spec)\.tsx$/;
const SKIP_DIRS =
  /\/(demo|exp|fixtures|__tests__|node_modules|app\/ui\/|app\/sandbox\/|app\/brand\/)/;

const TOOLTIP_SHORTCUT_OPEN = /<TooltipShortcut\b/;
const TOOLTIP_SHORTCUT_INLINE = /<TooltipShortcut[^>]*\bshortcut=/;
const SHELL_TOOLTIP_INLINE = /<Tooltip\b[^>]*\bshortcut=/;
const SHELL_TOOLTIP_PROP = /^\s*shortcut=\{\{\s*keys:/;
const KBD_IN_TOOLTIP = /<Kbd\s+variant=['"]tooltip['"]/;

function listFiles() {
  const out = execFileSync('git', ['ls-files', 'apps/web', 'packages/ui'], {
    cwd: repoRoot,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  return out
    .split('\n')
    .filter(f => f.endsWith('.tsx'))
    .filter(f => !SKIP_FILES.test(f) && !SKIP_DIRS.test(f));
}

/** @returns {{ file: string, line: number, snippet: string }[]} */
export function collectMatches() {
  const matches = [];
  for (const file of listFiles()) {
    let source;
    try {
      source = readFileSync(join(repoRoot, file), 'utf8');
    } catch {
      continue;
    }
    const lines = source.split('\n');
    let inTooltipShortcut = false;
    for (let i = 0; i < lines.length; i++) {
      const line = lines[i];
      if (TOOLTIP_SHORTCUT_OPEN.test(line)) {
        inTooltipShortcut = true;
        if (TOOLTIP_SHORTCUT_INLINE.test(line)) {
          matches.push({
            file,
            line: i + 1,
            snippet: line.trim().slice(0, 120),
          });
        }
      }
      if (inTooltipShortcut && /^\s*shortcut=/.test(line)) {
        matches.push({
          file,
          line: i + 1,
          snippet: line.trim().slice(0, 120),
        });
      }
      if (
        inTooltipShortcut &&
        line.includes('>') &&
        !line.includes('<TooltipShortcut')
      ) {
        inTooltipShortcut = false;
      }
      if (SHELL_TOOLTIP_INLINE.test(line) || SHELL_TOOLTIP_PROP.test(line)) {
        matches.push({
          file,
          line: i + 1,
          snippet: line.trim().slice(0, 120),
        });
      }
      if (
        KBD_IN_TOOLTIP.test(line) &&
        source.includes('TooltipContent') &&
        !file.includes('sidebar/controls.tsx')
      ) {
        matches.push({
          file,
          line: i + 1,
          snippet: line.trim().slice(0, 120),
        });
      }
    }
  }
  return matches;
}

export function countMatches() {
  return collectMatches().length;
}

function main() {
  const args = new Set(process.argv.slice(2));
  const matches = collectMatches();
  const count = matches.length;

  if (args.has('--list')) {
    for (const m of matches) {
      console.log(`${m.file}:${m.line}  ${m.snippet}`);
    }
    console.log(`tooltip-shortcut: ${count} occurrence(s)`);
  }

  if (args.has('--update')) {
    writeFileSync(
      BASELINE_PATH,
      `${JSON.stringify({ count, updatedAt: new Date().toISOString() }, null, 2)}\n`
    );
    console.log(`Updated baseline: ${count}`);
    return;
  }

  let baselineCount = Number.POSITIVE_INFINITY;
  try {
    const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8'));
    baselineCount = baseline.count;
  } catch {
    console.error(
      `Missing baseline ${BASELINE_PATH}; run with --update after reviewing matches.`
    );
    process.exit(1);
  }

  if (count > baselineCount) {
    console.error(
      `tooltip-shortcut ratchet: ${count} > baseline ${baselineCount}. Run with --list.`
    );
    process.exit(1);
  }

  if (args.has('--list')) return;
  console.log(`tooltip-shortcut ratchet ok (${count} ≤ ${baselineCount})`);
}

main();
