#!/usr/bin/env node
/**
 * node scripts/owned-process-guard.mjs   fail on a script that can leave a
 * browser or a server running after it ends
 *
 * Two rules, for scripts only (tests have a runner that owns their processes):
 *   browser  a Playwright launch that is neither `withBrowser` nor closed in a
 *            `finally`
 *   server   a package runner or a detached child started without `spawnOwned`
 *
 * ALLOWED holds the reviewed exceptions, each with its reason. A count may
 * only go down.
 */
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { stripComments } from './wall-clock-test-guard.mjs';

const HELPER = 'scripts/lib/owned-process.mjs';
const SCRIPT =
  /^(?:scripts|\.github\/scripts|(?:apps|packages)\/[^/]+\/scripts)\/.+\.[cm]?[jt]sx?$/u;
const TEST =
  /(?:^|\/)(?:__tests__|tests?|fixtures)\/|\.(?:test|spec|cases)\.[cm]?[jt]sx?$/u;

const BROWSER_LAUNCH =
  /\b(?:chromium|firefox|webkit|browserType|playwright)\s*\.launch(?:PersistentContext|Server)?\(/gu;
const CLOSES_IN_FINALLY =
  /\bfinally\s*(?:\{|\()[\s\S]{0,600}?(?:\bclose\w*\(|\bcleanup\(|\bdispose\()/u;
const DETACHED = /\bdetached:\s*true\b/gu;
const RUNNER_SPAWN =
  /(?<![.\w])spawn\(\s*['"](?:pnpm|npm|npx|yarn|doppler|next|storybook)['"]/gu;
// `spawn` is often a parameter that defaults to spawnSync, which cannot leave
// a child behind. Only an imported `spawn` starts a process that keeps running.
const IMPORTS_SPAWN =
  /\bimport\s*\{[^}]*(?<![\w$])spawn\s*[,}][^;]*child_process/u;

export const RULES = Object.freeze({
  browser: {
    what: 'a script launches a browser and can end without closing it',
    fix: 'Use withBrowser(chromium, options, async browser => { ... }) from scripts/lib/owned-process.mjs, or close the browser in a `finally`. A caught error with an open browser keeps Node and the browser running for good.',
    count: code => {
      const launches = (code.match(BROWSER_LAUNCH) ?? []).length;
      return CLOSES_IN_FINALLY.test(code) ? 0 : launches;
    },
  },
  server: {
    what: 'a script starts a server that can outlive it',
    fix: 'Use spawnOwned(...) and stopOwned(child) from scripts/lib/owned-process.mjs. Signalling the outer pnpm or doppler leaves the server and its workers running, about 4 GB for next dev.',
    count: code =>
      (code.match(DETACHED) ?? []).length +
      (IMPORTS_SPAWN.test(code) ? (code.match(RUNNER_SPAWN) ?? []).length : 0),
  },
});

// Reviewed when the guard was added. Lower a count when you move a script onto
// the helpers; never add one.
export const ALLOWED = Object.freeze({
  browser: {
    // Known debt: run by hand with a visible browser that stays open after a
    // caught error. Move these to withBrowser.
    'apps/web/scripts/linear-compare/auth-linear-simple.ts': 1,
    'apps/web/scripts/linear-compare/auth-linear.ts': 1,
    'apps/web/scripts/linear-compare/auth-ours-simple.ts': 1,
    'apps/web/scripts/linear-compare/auth-ours.ts': 1,
    // A failure ends Node, and Playwright kills its browser when Node exits.
    'apps/web/scripts/linear-compare/compare-dashboards.ts': 1,
    'apps/web/scripts/linear-compare/compare-landing-pages.ts': 1,
    'apps/web/scripts/match-linear-surfaces.mjs': 1,
    'apps/web/scripts/release-browser-traffic-receipt.ts': 1,
    'apps/web/scripts/verify-design.mjs': 1,
    'scripts/dsc-shell-crawl.mjs': 1,
    'scripts/golden-path-walk/walk.mjs': 1,
  },
  server: {
    // Own process-group cleanup, with a timeout.
    '.github/scripts/pr-visual-story-capture.mjs': 1,
    'apps/desktop/scripts/capture-memory-baseline.mjs': 2,
    'apps/desktop/scripts/startup-budget.mjs': 1,
    'apps/ios/scripts/capture-budget.mjs': 1,
    'scripts/component-live-storybook-lifecycle.mjs': 2,
    'scripts/lib/mutation-lifecycle.mjs': 1,
    'scripts/security/deepsec-native-run.mjs': 1,
    // One command that ends by itself.
    '.github/scripts/pr-visual-capture-footer.mjs': 1,
    'scripts/funnel-judge/preview-gate.mjs': 1,
    'scripts/golden-path-walk/run-inbox-delivery.mjs': 1,
  },
});

/**
 * @param {Iterable<string>} files
 * @param {(file: string) => string} read
 * @param {Record<string, Record<string, number>>} [allowed]
 * @returns {{ rule: string, file: string, found: number, allowed: number }[]}
 */
export function violations(files, read, allowed = ALLOWED) {
  const bad = [];
  for (const file of files) {
    if (!SCRIPT.test(file) || TEST.test(file) || file === HELPER) continue;
    let text;
    try {
      text = read(file);
    } catch {
      continue; // deleted in the working tree
    }
    if (!/launch|spawn|detached/u.test(text)) continue;
    const code = stripComments(text, 'js');
    for (const [rule, { count }] of Object.entries(RULES)) {
      const found = count(code);
      const limit = allowed[rule]?.[file] ?? 0;
      if (found > limit) bad.push({ rule, file, found, allowed: limit });
    }
  }
  return bad;
}

export function main() {
  const git = args =>
    spawnSync('git', args, { encoding: 'utf8', maxBuffer: 1 << 28 }).stdout;
  const root = git(['rev-parse', '--show-toplevel']).trim();
  const files = git([
    '-C',
    root,
    'ls-files',
    '-z',
    '--cached',
    '--others',
    '--exclude-standard',
  ]).split('\0');
  const bad = violations(new Set(files), file =>
    readFileSync(join(root, file), 'utf8')
  );
  for (const [rule, { what, fix }] of Object.entries(RULES)) {
    const mine = bad.filter(entry => entry.rule === rule);
    if (!mine.length) continue;
    console.error(`owned-process-guard [${rule}]: ${what}`);
    for (const { file, found, allowed } of mine)
      console.error(`  ${file}: ${found} found, ${allowed} allowed`);
    console.error(`  Fix: ${fix}`);
  }
  return bad.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = main();
