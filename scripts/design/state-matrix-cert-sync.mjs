/**
 * Cross-check state-matrix.md Story paths against adjacent Storybook files.
 * Informational for agents; fails only on explicit broken doc↔story links.
 */
import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const DEFAULT_ROOT = fileURLToPath(new URL('../..', import.meta.url));

/** @param {string} md */
export function extractStateMatrixStories(md) {
  const rows = [];
  for (const line of md.split('\n')) {
    if (!line.startsWith('|') || line.includes('---')) continue;
    const cells = line
      .split('|')
      .map(c => c.trim())
      .filter(Boolean);
    if (cells.length < 4 || cells[0] === 'State') continue;
    const story = cells[3]?.replace(/^`(.+)`$/, '$1');
    const primitive = cells[4]?.replace(/^`(.+)`$/, '$1');
    if (story && primitive && !primitive.includes('---'))
      rows.push({ state: cells[0], story, primitive });
  }
  return rows;
}

/**
 * @param {string} repoRoot
 * @param {{limit?: number, shadcnOnly?: boolean}} [options]
 */
export function validateStateMatrixCertSync(
  repoRoot = DEFAULT_ROOT,
  options = {}
) {
  const mdPath = join(repoRoot, 'docs/design-system/state-matrix.md');
  const md = readFileSync(mdPath, 'utf8');
  const rows = extractStateMatrixStories(md).slice(0, options.limit ?? 500);
  const errors = [];
  for (const row of rows) {
    if (options.shadcnOnly && !row.story.startsWith('shadcn/')) continue;
    const storyLeaf = row.story.split('/').pop();
    const abs = join(repoRoot, row.primitive);
    if (!existsSync(abs)) continue;
    const storyPath = abs.replace(/\.tsx$/, '.stories.tsx');
    if (!existsSync(storyPath)) {
      errors.push(
        `${row.primitive}: matrix story ${row.story} but no ${storyPath}`
      );
      continue;
    }
    const storySource = readFileSync(storyPath, 'utf8');
    const hasExport = new RegExp(`export const ${storyLeaf}\\b`).test(
      storySource
    );
    const hasName = new RegExp(`name:\\s*['"]${storyLeaf}['"]`).test(
      storySource
    );
    if (!hasExport && !hasName)
      errors.push(
        `${storyPath}: state-matrix expects story ${row.story} (export ${storyLeaf} or CSF name)`
      );
  }
  return { ok: !errors.length, errors, checked: rows.length };
}
