import { existsSync, readdirSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { routeChangedFiles } from '../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import {
  certConsumerStories,
  stories,
  unlandedStories,
} from '../../../.github/scripts/pr-visual-story-capture-data.mjs';
import { resolveStoryCaptureRoute } from '../../../.github/scripts/pr-visual-story-capture-resolve.mjs';
import { UNROUTED_PATHS } from './fixtures/unrouted-paths.mjs';

const ROOT = path.resolve(import.meta.dirname, '../../..');
const FEATURES = 'apps/web/components/features';

/** Storybook's own id derivation: title sanitized, story name startCased. */
const sanitize = value =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const startCase = value =>
  value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');

/** Ids a story file actually declares, or null when the file is absent. */
function declaredStoryIds(file) {
  const absolute = path.join(ROOT, file);
  if (!existsSync(absolute)) return null;
  const source = readFileSync(absolute, 'utf8');
  const title = /^\s*title:\s*['"`]([^'"`]+)['"`]/mu.exec(source)?.[1];
  if (!title) return new Set();
  const exports = [...source.matchAll(/^export const ([A-Z]\w*):\s*Story/gmu)];
  return new Set(
    exports.map(
      ([, name]) => `${sanitize(title)}--${sanitize(startCase(name))}`
    )
  );
}

const storyFileFor = file =>
  file.endsWith('.stories.tsx')
    ? file
    : file.replace(/\.tsx?$/, '.states.stories.tsx');

describe('cert consumer story registrations', () => {
  it('every mapping resolves to its own story route', () => {
    for (const [file] of certConsumerStories) {
      const target = `${FEATURES}/${file}`;
      expect(resolveStoryCaptureRoute(target, [target]), target).toBe(
        `/iframe.html?id=${
          certConsumerStories.find(([f]) => f === file)[1]
        }&viewMode=story`
      );
    }
  });

  it('every mapping targets a state or keyboard story, never a default', () => {
    for (const [file, id] of certConsumerStories) {
      expect(id, file).toMatch(/--(?:keyboard-|.*-)/);
      expect(id, file).not.toMatch(/--default$/);
    }
  });

  it('a landed story file really declares the registered id', () => {
    for (const [file, id] of certConsumerStories) {
      const declared = declaredStoryIds(`${FEATURES}/${storyFileFor(file)}`);
      if (declared === null) continue;
      const released = declared.size > 0 && !unlandedStories[id];
      if (released) expect(declared, `${file} -> ${id}`).toContain(id);
    }
  });

  it('an unlanded record names the PR that adds its story', () => {
    for (const [id, pr] of Object.entries(unlandedStories))
      expect(pr, id).toMatch(/^#[1-9]\d*$/);
  });

  it('no unlanded record outlives the story file it waits on', () => {
    const stale = Object.entries(unlandedStories).filter(([id]) => {
      const entry = certConsumerStories.find(([, mapped]) => mapped === id);
      if (!entry) return false;
      const declared = declaredStoryIds(
        `${FEATURES}/${storyFileFor(entry[0])}`
      );
      return declared !== null && declared.has(id);
    });
    expect(
      stale,
      'these story files have landed: delete their ids from unlandedStories in .github/scripts/pr-visual-story-capture-data.mjs in the PR that adds the story'
    ).toEqual([]);
  });
});

describe('tasks table story registration', () => {
  it('captures the wrapped-row story for the component and its story file', () => {
    const base = `${FEATURES}/dashboard/tasks/TaskDataTable`;
    const id = 'dashboard-tasks-taskdatatable--multiline-task-rows';
    expect(declaredStoryIds(`${base}.stories.tsx`)).toContain(id);
    for (const file of [`${base}.tsx`, `${base}.stories.tsx`]) {
      const result = routeChangedFiles([file]);
      expect(result.missingCoverage, file).toBeUndefined();
      expect(result.routes, file).toEqual([
        `/iframe.html?id=${id}&viewMode=story`,
      ]);
    }
  });
});

describe('founder demo story registration', () => {
  it('captures the recording surface story for the component', () => {
    const file = `${FEATURES}/demo/FounderDemoRecordingSurface.tsx`;
    const id = 'features-demo-founderdemorecordingsurface--default';
    expect(
      declaredStoryIds(
        `${FEATURES}/demo/FounderDemoRecordingSurface.stories.tsx`
      )
    ).toContain(id);
    const result = routeChangedFiles([file]);
    expect(result.missingCoverage).toBeUndefined();
    expect(result.routes).toEqual([`/iframe.html?id=${id}&viewMode=story`]);
  });
});

describe('tasks toolbar story registration', () => {
  it('captures the scrolling assignment tabs beside the live tasks page', () => {
    const base = `${FEATURES}/dashboard/tasks/TaskWorkspaceHeaderBar`;
    const id =
      'features-dashboard-tasks-taskworkspaceheaderbar-states--long-content-assignment-subviews';
    expect(declaredStoryIds(`${base}.states.stories.tsx`)).toContain(id);
    const result = routeChangedFiles([
      `${base}.tsx`,
      `${base}.states.stories.tsx`,
    ]);
    expect(result.missingCoverage).toBeUndefined();
    expect(result.routes).toEqual([
      '/app/tasks',
      `/iframe.html?id=${id}&viewMode=story`,
    ]);
  });
});

describe('negative routing fixtures cannot collide with registrations', () => {
  const registered = new Set(
    [...stories, ...certConsumerStories].map(([file]) => `${FEATURES}/${file}`)
  );

  it('every canonical unrouted path stays uncapturable and unregistered', () => {
    for (const fixture of UNROUTED_PATHS) {
      expect(registered.has(fixture), `${fixture} is registered`).toBe(false);
      expect(routeChangedFiles([fixture]).missingCoverage, fixture).toEqual([
        { file: fixture, reason: 'unsupported-surface' },
      ]);
    }
  });

  it('no test asserts unsupported-surface for a registered path', () => {
    const dir = path.join(ROOT, 'scripts/lib/__tests__');
    const offenders = [];
    for (const name of readdirSync(dir)) {
      if (!/\.test\.mjs$/u.test(name)) continue;
      const source = readFileSync(path.join(dir, name), 'utf8');
      // Only a path asserted *as unmapped* is a collision; a positive
      // assertion ("this registered file captures its story") lives in the
      // same files and is the opposite.
      for (const block of source.split(/(?=^\s*(?:it|test)\(|^\s*\[)/mu)) {
        if (!/unsupported-surface/u.test(block)) continue;
        if (!/missingCoverage|routes/u.test(block)) continue;
        for (const match of block.matchAll(/'((?:apps)\/web\/[^']+)'/gu))
          if (registered.has(match[1])) offenders.push(`${name}: ${match[1]}`);
      }
    }
    expect(offenders).toEqual([]);
  });
});
