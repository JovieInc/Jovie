#!/usr/bin/env node
/**
 * A settled design changes in its written rule, not only in the test that
 * protects it.
 *
 * On 2026-12-23 (#29557) and again on 2026-12-26 (#29970) a pull request
 * changed the What's new card and, in the same diff, dropped the test line that
 * said what the card must not be. Every check was green both times. A design
 * test's "must not" line may still go, but a written rule has to change with
 * it, so the rule, the check and the next drawing keep saying the same thing.
 *
 *   node scripts/invariants/settled-design.mjs --check
 */
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { loadDiffFiles, resolveBaseRef } from './gate-weakening-detector.mjs';

const REPO_ROOT = fileURLToPath(new URL('../../', import.meta.url));

/** Where a design rule is written. Changing any of them counts. */
export const WRITTEN_RULES = [
  'docs/design-system/TASTE.md',
  'docs/DESIGN_TOKENS.md',
  '.claude/rules/ui.md',
  'canon/DESIGN.md',
  'DESIGN.md',
];
const DESIGN_TEST =
  /^apps\/web\/tests\/unit\/(?:design-system\/|.*(?:ratchet|source-guard))[^]*\.test\.tsx?$/;
const MUST_NOT =
  /expect\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)\s*\.not\s*\.to\w+\((?:[^()]|\((?:[^()]|\([^()]*\))*\))*\)/g;
const TEST_START = /^\s*(?:it|test)(?:\.\w+)*\(/;
const NAMED_SOURCE = /['"`]([\w()[\]@.\-/]+\.(?:tsx?|css|mjs))['"`]/g;

const squeeze = text => text.replace(/\s+/g, '');

/** Every "must not" line with the test it stands in. */
export function mustNots(source) {
  const lines = (source ?? '').split('\n');
  const tests = [];
  for (const line of lines) {
    if (TEST_START.test(line) || tests.length === 0) tests.push([]);
    tests.at(-1).push(line);
  }
  return tests.flatMap(test => {
    const body = test.join('\n');
    const title = /\(\s*(['"`])([^]*?)\1/.exec(body)?.[2] ?? '';
    const sources = [...body.matchAll(NAMED_SOURCE)].map(match => match[1]);
    return (body.match(MUST_NOT) ?? []).map(line => ({ line, title, sources }));
  });
}

/**
 * @param {{ path: string, previousPath?: string | null, before: string | null, after: string | null }[]} files
 * @param {(path: string) => boolean} [exists] whether a source is still there
 */
export function droppedDesignLines(files, exists = sourceExists) {
  if (
    files.some(
      file => WRITTEN_RULES.includes(file.path) && file.after !== file.before
    )
  )
    return [];
  const kept = new Set(
    files.flatMap(file => mustNots(file.after).map(item => squeeze(item.line)))
  );
  return files
    .filter(
      file =>
        DESIGN_TEST.test(file.previousPath ?? file.path) && file.before != null
    )
    .flatMap(file =>
      mustNots(file.before)
        .filter(item => !kept.has(squeeze(item.line)))
        // The component the line was about is gone, so the line can go too.
        .filter(item => item.sources.every(exists))
        .map(item => ({ path: file.path, title: item.title, line: item.line }))
    );
}

function sourceExists(path) {
  // A stylesheet that went away while its component stayed is a change.
  const names = [path, path.replace(/\.css$/, '.tsx')];
  return ['', 'apps/web', 'packages/ui'].some(root =>
    names.some(name => existsSync(join(REPO_ROOT, root, name)))
  );
}

export function report(dropped) {
  if (!dropped.length) return 'settled-design: PASS\n';
  return [
    'settled-design: this change drops a design rule only in its test.',
    ...dropped.map(
      item =>
        `- ${item.path}: "${item.title}"\n    ${item.line.replace(/\s+/g, ' ')}`
    ),
    'If the design is meant to stay, put the line back and fix the change.',
    `If the design really changed, change its written rule in the same pull request: ${WRITTEN_RULES.join(', ')}.`,
    '',
  ].join('\n');
}

export function main(env = process.env, cwd = process.cwd()) {
  const dropped = droppedDesignLines(
    loadDiffFiles(cwd, resolveBaseRef(cwd, env))
  );
  process.stdout.write(report(dropped));
  return dropped.length ? 1 : 0;
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href)
  process.exitCode = main();
