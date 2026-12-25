#!/usr/bin/env node
/**
 * How many app source files the picture check can place on a screen.
 *
 * `Rendered UI` is required, so a changed file the router can't place blocks
 * its PR (`unsupported-surface`), and one it sends to the homepage by default
 * gets a picture of a page that never draws it. This counts both over every
 * source file a page or story reaches, plus the files behind a screen that it
 * skips, so neither number can fall by calling a visible file invisible.
 *
 * Exit 0 when every count is within its target, 1 when one is over.
 */
import { execFileSync } from 'node:child_process';
import { resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { importClosure } from '../../scripts/lib/component-import-closure.mjs';
import { renderingRoots } from '../../scripts/lib/rendering-reachability.mjs';
import {
  PUBLIC_HOME_CAPTURE_ROUTE,
  routeChangedFiles,
} from './pr-visual-capture-surfaces.mjs';

const HOME_PAGE = 'apps/web/app/(home)/page.tsx';
const SOURCE =
  /^(?:apps\/web\/(?:app|components|lib|hooks|data)|packages\/ui)\/.*\.(?:tsx?|css)$/u;
/** Roots a person sees. Route handlers, sitemap, robots and manifest are not. */
const SCREEN =
  /(?:\/(?:page|layout|template|error|global-error|not-found|loading|default)|\.stories)\.tsx$/u;
const TEST = /\.(?:test|spec)\.|(?:^|\/)(?:__tests__|tests)\//u;
/**
 * `skippedOnScreen` was 5.6% of files on 2026-12-23. It is a share, because the
 * app gains files every hour and a fixed count would fail with no router change.
 */
export const targets = files => ({
  unplaced: 150,
  wrongHome: 100,
  skippedOnScreen: Math.floor(files * 0.06),
});

export function coverage(
  files,
  { homeFiles, screenFiles },
  route = routeChangedFiles
) {
  const counts = {
    files: files.length,
    unplaced: 0,
    wrongHome: 0,
    skippedOnScreen: 0,
  };
  for (const file of files) {
    const plan = route([file]);
    if (plan.missingCoverage?.some(gap => gap.reason === 'unsupported-surface'))
      counts.unplaced++;
    else if (!plan.shouldReview)
      counts.skippedOnScreen += screenFiles.has(file) ? 1 : 0;
    else if (
      plan.routes.length === 1 &&
      plan.routes[0] === PUBLIC_HOME_CAPTURE_ROUTE &&
      !homeFiles.has(file)
    )
      counts.wrongHome++;
  }
  return counts;
}

export function reachedSources(root) {
  const reached = new Set(importClosure(root, renderingRoots(root)).files);
  return execFileSync('git', ['ls-files', 'apps/web', 'packages/ui'], {
    cwd: root,
    encoding: 'utf8',
    maxBuffer: 1 << 28,
  })
    .split('\n')
    .filter(file => SOURCE.test(file) && !TEST.test(file) && reached.has(file));
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  const root = resolve(fileURLToPath(new URL('../..', import.meta.url)));
  const reach = entries => new Set(importClosure(root, entries).files);
  const counts = coverage(reachedSources(root), {
    homeFiles: reach([HOME_PAGE]),
    screenFiles: reach(renderingRoots(root).filter(f => SCREEN.test(f))),
  });
  const limits = targets(counts.files);
  const over = Object.keys(limits).filter(key => counts[key] > limits[key]);
  console.log(JSON.stringify({ ...counts, targets: limits, over }));
  process.exitCode = over.length ? 1 : 0;
}
