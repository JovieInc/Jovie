import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  certConsumerStories,
  unlandedStories,
} from '../../../.github/scripts/pr-visual-story-capture-data.mjs';
import { resolveStoryCaptureRoute } from '../../../.github/scripts/pr-visual-story-capture-resolve.mjs';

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
    expect(stale).toEqual([]);
  });
});
