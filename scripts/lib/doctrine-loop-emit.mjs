#!/usr/bin/env node
// Doctrine-loop emitters (JOV-17471, JovieInc/ci canon/DOCTRINE-LOOP.md).
//
// The doctrine loop in JovieInc/ci runs on two repository_dispatch events and no
// timer. Jovie owns the facts behind both, so Jovie emits them when they change
// on main:
//
//   model-released  ops/registry/capacity.json `modelFamilies` moved a family's
//                   `latest` (model_families.py sync, or a rollback). One dispatch
//                   per family, client_payload.model = the family key.
//   retro-batch     a postmortem under docs/postmortems/ merged with
//                   `failure_classes`. One dispatch per push,
//                   client_payload.classes = comma-separated doctrine class ids.
//
// Jovie postmortem classes that name the same failure as a doctrine class are
// translated (CLASS_ALIASES); any other class passes through unchanged, so the
// loop reports it as uncovered and proposes a class for it.
//
//   node scripts/lib/doctrine-loop-emit.mjs --before SHA --after SHA
//
// prints one repository_dispatch body per line; the Doctrine Loop Emit workflow
// posts each to JovieInc/ci with a short-lived jovie-bot token.

import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { parseFrontmatter } from '../postmortem-linkage-check.mjs';

export const CAPACITY_PATH = 'ops/registry/capacity.json';
export const POSTMORTEM_DIR = 'docs/postmortems/';
export const CLASS_ALIASES = Object.freeze({
  'non-convergent-control-loop': 'non-convergent-loop',
  'unowned-incident': 'unowned-red',
});

const NON_POSTMORTEM = new Set(['README.md', 'TEMPLATE.md']);

/** Families whose `latest` differs between two capacity.json texts (new families count). */
export function movedFamilies(beforeText, afterText) {
  const families = text =>
    text ? (JSON.parse(text).modelFamilies?.families ?? {}) : {};
  const before = families(beforeText);
  const after = families(afterText);
  return Object.entries(after)
    .filter(
      ([key, family]) => family?.latest && before[key]?.latest !== family.latest
    )
    .map(([key, family]) => ({
      family: key,
      from: before[key]?.latest ?? null,
      to: family.latest,
    }))
    .sort((a, b) => a.family.localeCompare(b.family));
}

/** True for a postmortem document path (not the index, template or reports). */
export function isPostmortem(path) {
  if (!path.startsWith(POSTMORTEM_DIR) || !path.endsWith('.md')) return false;
  const rest = path.slice(POSTMORTEM_DIR.length);
  return !rest.includes('/') && !NON_POSTMORTEM.has(rest);
}

/** Doctrine class ids named by a set of postmortem sources, deduplicated and sorted. */
export function retroClasses(sources) {
  const classes = new Set();
  for (const source of sources) {
    const raw = parseFrontmatter(source)?.failure_classes;
    for (const id of Array.isArray(raw) ? raw : []) {
      const clean = String(id).trim();
      if (clean) classes.add(CLASS_ALIASES[clean] ?? clean);
    }
  }
  return [...classes].sort();
}

/**
 * The repository_dispatch bodies one push to main owes the doctrine loop.
 * @param {{ capacityBefore: string, capacityAfter: string, postmortems: Array<{ path: string, source: string }>, after: string }} push
 */
export function planDispatches({
  capacityBefore,
  capacityAfter,
  postmortems,
  after,
}) {
  /** @type {Array<{ event_type: string, client_payload: Record<string, string | null> }>} */
  const dispatches = movedFamilies(capacityBefore, capacityAfter).map(move => ({
    event_type: 'model-released',
    client_payload: {
      model: move.family,
      from: move.from,
      to: move.to,
      source: `JovieInc/Jovie@${after}`,
    },
  }));
  const classes = retroClasses(postmortems.map(p => p.source));
  if (classes.length) {
    dispatches.push({
      event_type: 'retro-batch',
      client_payload: {
        classes: classes.join(','),
        postmortems: postmortems.map(p => p.path).join(','),
        source: `JovieInc/Jovie@${after}`,
      },
    });
  }
  return dispatches;
}

const git = (args, cwd) =>
  execFileSync('git', args, {
    cwd,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
const showOrEmpty = (sha, path, cwd) => {
  try {
    return git(['show', `${sha}:${path}`], cwd);
  } catch {
    return '';
  }
};

/** Read the two trees of a push and plan its dispatches. */
export function planFromGit(before, after, cwd = process.cwd()) {
  const changed = git(
    ['diff', '--name-only', '--diff-filter=AM', before, after],
    cwd
  )
    .split('\n')
    .filter(Boolean);
  const postmortems = changed
    .filter(isPostmortem)
    .map(path => ({ path, source: showOrEmpty(after, path, cwd) }))
    .filter(p => retroClasses([p.source]).length);
  return planDispatches({
    capacityBefore: changed.includes(CAPACITY_PATH)
      ? showOrEmpty(before, CAPACITY_PATH, cwd)
      : '',
    capacityAfter: changed.includes(CAPACITY_PATH)
      ? showOrEmpty(after, CAPACITY_PATH, cwd)
      : '',
    postmortems,
    after,
  });
}

export function main(argv = process.argv.slice(2)) {
  const arg = name => {
    const i = argv.indexOf(name);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const before = arg('--before');
  const after = arg('--after');
  if (!before || !after) throw new Error('usage: --before SHA --after SHA');
  for (const body of planFromGit(before, after))
    console.log(JSON.stringify(body));
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  try {
    process.exit(main());
  } catch (error) {
    console.error(`doctrine-loop-emit: ${error.message}`);
    process.exit(1);
  }
}
