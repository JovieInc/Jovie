import { execFileSync } from 'node:child_process';
import { posix } from 'node:path';
import { routeChangedFiles } from '../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { captureStoryId } from '../../.github/scripts/pr-visual-story-capture.mjs';
import {
  componentForStoryFile,
  repoPathForImport,
} from '../lib/component-story-evidence-lib.mjs';

const APP = 'apps/web/app/';
const UI_SOURCE =
  /^(?:apps\/web\/(?:app|components|features|styles|lib|data|\.storybook)\/|packages\/ui\/)/;
const STORY = /\.stories\.[cm]?[jt]sx?$/;
const TEST = /\.(?:spec|test|test-helpers)\.[cm]?[jt]sx?$/;
const VISUAL_SOURCE = /\.(?:[jt]sx|css|scss)$/;
const PAGE = /\/page\.[jt]sx?$/;

export const VIEWPORTS = { desktop: 1440, mobile: 390 };

export function git(...args) {
  return execFileSync('git', args, {
    encoding: 'utf8',
    maxBuffer: 64 << 20,
  }).trimEnd();
}

export function readPlan(headRef = 'HEAD', baseRef = 'origin/main') {
  const head = git(
    'rev-parse',
    '--verify',
    '--end-of-options',
    `${headRef}^{commit}`
  );
  const base = git(
    'rev-parse',
    '--verify',
    '--end-of-options',
    `${baseRef}^{commit}`
  );
  const mergeBase = git('merge-base', head, base);
  const changed = git(
    'diff',
    '--no-renames',
    '--name-only',
    '-z',
    mergeBase,
    head
  )
    .split('\0')
    .filter(Boolean);
  const tracked = git('ls-tree', '-r', '--name-only', '-z', head)
    .split('\0')
    .filter(Boolean);
  return { head, base: mergeBase, ...selectScreens(changed, tracked) };
}

function staticRoute(file, tracked) {
  if (!file.startsWith(APP)) return null;
  let dir = posix.dirname(file);
  while (dir.startsWith(APP) || dir === APP.slice(0, -1)) {
    if (
      [...tracked].some(path => PAGE.test(path) && posix.dirname(path) === dir)
    ) {
      const parts = dir
        .slice(APP.length)
        .split('/')
        .filter(part => part && !part.startsWith('('));
      if (
        parts.some(
          part =>
            !/^[a-z0-9_-]+$/i.test(part) ||
            part.startsWith('_') ||
            part === 'api'
        )
      )
        return null;
      return `/${parts.join('/')}`;
    }
    dir = posix.dirname(dir);
  }
  return null;
}

export function selectScreens(changed, trackedPaths) {
  const tracked = new Set(trackedPaths);
  const components = changed.filter(
    file =>
      UI_SOURCE.test(file) &&
      file.endsWith('.tsx') &&
      !STORY.test(file) &&
      !TEST.test(file)
  );
  const pages = new Set(
    trackedPaths.filter(file => file.startsWith(APP) && PAGE.test(file))
  );
  const stories = new Set();
  const withStory = new Set();
  for (const file of trackedPaths) {
    if (!STORY.test(file)) continue;
    const component = componentForStoryFile(file, components);
    if (component) withStory.add(component);
    if (component || changed.includes(file)) stories.add(file);
  }

  const routes = new Set();
  const missing = new Set();
  for (const file of changed) {
    if (TEST.test(file)) continue;
    if (STORY.test(file) && UI_SOURCE.test(file)) {
      if (!tracked.has(file)) missing.add(file);
      continue;
    }
    const canonical = routeChangedFiles([file], {
      fallback: false,
    });
    const exact = canonical.routes.filter(
      route => !captureStoryId(route) || !withStory.has(file)
    );
    const staticPage =
      tracked.has(file) &&
      !exact.length &&
      !withStory.has(file) &&
      VISUAL_SOURCE.test(file)
        ? staticRoute(file, pages)
        : null;
    for (const route of exact) routes.add(route);
    if (staticPage) routes.add(staticPage);
    if (
      canonical.missingCoverage?.some(
        item => item.reason === 'missing-state-producer'
      ) ||
      (!exact.length &&
        !staticPage &&
        !withStory.has(file) &&
        UI_SOURCE.test(file) &&
        VISUAL_SOURCE.test(file))
    )
      missing.add(file);
  }
  return {
    routes: [...routes].sort(),
    stories: [...stories].sort(),
    missing: [...missing].sort(),
  };
}

export function expandTargets(plan, entries = {}) {
  const targets = plan.routes.map(route => ({ route, source: route }));
  const covered = new Set();
  const stories = new Set(plan.stories);
  for (const entry of Object.values(entries)) {
    if (entry?.type !== 'story' || !/^[a-z0-9-]+--[a-z0-9-]+$/.test(entry.id))
      continue;
    const source = repoPathForImport(entry.importPath);
    if (!stories.has(source)) continue;
    covered.add(source);
    const route = `/iframe.html?id=${entry.id}&viewMode=story`;
    const index = targets.findIndex(target => target.route === route);
    if (index !== -1) targets[index].source = source;
    else targets.push({ route, source });
  }
  return {
    targets: targets.sort((a, b) => a.route.localeCompare(b.route)),
    missingStories: plan.stories.filter(file => !covered.has(file)),
  };
}
