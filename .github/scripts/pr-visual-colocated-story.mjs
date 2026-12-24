import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';

const REPO_ROOT = path.resolve(import.meta.dirname, '../..');

// Storybook's id derivation: sanitized title, then the startCased export name.
const sanitizeStoryPart = value =>
  value
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-|-$/g, '');
const startCaseExport = value =>
  value
    .replace(/([a-z0-9])([A-Z])/g, '$1 $2')
    .replace(/([A-Z]+)([A-Z][a-z])/g, '$1 $2');

// A placeholder or blank state would pass the gate while showing none of the
// changed UI, so the fallback never picks one.
const PLACEHOLDER_STORY = /Loading|Skeleton|Hidden|Empty|Error|Offline|Denied/;
const COMPOSED_STATE_STORY = /^(?:Partial|LongContent)/;

function composedStoryId(storyFile, root) {
  const absolute = path.join(root, storyFile);
  if (!existsSync(absolute)) return null;
  const source = readFileSync(absolute, 'utf8');
  const meta = /^(?:const meta\b|export default\b)/mu.exec(source);
  if (!meta) return null;
  const title = /^\s*title:\s*['"`]([^'"`]+)['"`]/mu.exec(
    source.slice(meta.index)
  )?.[1];
  if (!title) return null;
  const names = [...source.matchAll(/^export const ([A-Z]\w*):\s*Story\b/gmu)]
    .map(([, name]) => name)
    .filter(name => !PLACEHOLDER_STORY.test(name));
  const name = names.find(n => COMPOSED_STATE_STORY.test(n)) ?? names[0];
  if (!name) return null;
  return `${sanitizeStoryPart(title)}--${sanitizeStoryPart(startCaseExport(name))}`;
}

/**
 * A component, or a story file, with its own colocated story renders that
 * story: the `.states.stories.tsx` composed state first, then the component
 * story. A file with no colocated story, or a story with only placeholder
 * states, stays an `unsupported-surface` gap.
 */
function storyFileRoute(storyFile, root) {
  const id = composedStoryId(storyFile, root);
  return id ? `/iframe.html?id=${id}&viewMode=story` : null;
}

export function colocatedStoryRoute(file, root = REPO_ROOT) {
  if (!/^(?:apps\/web|packages\/ui)\/.+\.tsx$/.test(file)) return null;
  const base = file.replace(/(?:\.states)?(?:\.stories)?\.tsx$/, '');
  for (const storyFile of [
    `${base}.states.stories.tsx`,
    `${base}.stories.tsx`,
  ]) {
    const route = storyFileRoute(storyFile, root);
    if (route) return route;
  }
  return null;
}

/** A composed states story only. A regular `.stories.tsx` does not count. */
export function statesStoryRoute(file, root = REPO_ROOT) {
  if (!/^(?:apps\/web|packages\/ui)\/.+\.tsx$/.test(file)) return null;
  const base = file.replace(/(?:\.states)?(?:\.stories)?\.tsx$/, '');
  return storyFileRoute(`${base}.states.stories.tsx`, root);
}

// App, lib and feature files must prove a capture; other files may fall back
// to the public home capture when the caller allows it.
const CAPTURE_REQUIRED_FILE =
  /^apps\/web\/(?:app\/(?!\((?:marketing|home)\)\/)|lib\/(?!content-records\/marketing-page\.ts$)|components\/features\/)/;

/**
 * Route a file no named capture claims. Returns false when it should fall back
 * to the public home capture; otherwise adds its colocated story or records an
 * `unsupported-surface` gap.
 */
export function routeColocatedStory(
  file,
  { fallback, routes, missingCoverage }
) {
  if (fallback && !CAPTURE_REQUIRED_FILE.test(file)) return false;
  const story = colocatedStoryRoute(file);
  if (story) routes.add(story);
  else missingCoverage.push({ file, reason: 'unsupported-surface' });
  return true;
}
