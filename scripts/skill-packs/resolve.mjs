// Record a hand-resolved skill pack merge (see freshness.mjs).
//
// When the weekly freshness run reports `conflict` (or `risk` that a reviewer
// accepts), a repair agent edits the vendored copy to carry upstream plus our
// overlays, then runs:
//
//   node scripts/skill-packs/freshness.mjs --resolved <pack> [--allow-drop]
//
// which moves the pack's base to upstream HEAD, re-hashes skills-lock.json and
// moves the governance guard's pinned literal. It refuses when the copy is
// missing lines upstream added, so a "resolution" cannot silently discard
// upstream; --allow-drop is the deliberate escape and belongs in the PR body.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { formatManifest, MANIFEST_PATH, updatePins } from './freshness.mjs';
import { addedLines } from './risk.mjs';
import {
  isBinary,
  readLocalTree,
  readUpstreamTrees,
  resolveUpstreamHead,
  resolveUpstreamTag,
  SHA,
  same,
  scopeTree,
} from './trees.mjs';

/**
 * Record a hand-resolved merge: the vendored copy already holds upstream
 * `head` plus our overlays, so `head` becomes the new base. Run after a repair
 * agent resolves a `conflict` (or reviews a `risk`) by editing the copy.
 * @param {{
 *   root?: string,
 *   name: string,
 *   head?: string,
 *   allowDrop?: boolean,
 *   resolveHead?: (source: string) => string,
 *   resolveTag?: (source: string, pattern: string) => {sha: string, tag: string},
 *   readTrees?: Function,
 *   now?: Date,
 * }} options
 */
export async function recordResolution({
  root = process.cwd(),
  name,
  head,
  allowDrop = false,
  resolveHead = resolveUpstreamHead,
  resolveTag = resolveUpstreamTag,
  readTrees = readUpstreamTrees,
  now = new Date(),
}) {
  const manifestPath = resolve(root, MANIFEST_PATH);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const pack = manifest.packs.find(candidate => candidate.name === name);
  if (!pack) throw new Error(`no pack named ${name} in ${MANIFEST_PATH}`);
  const target =
    head ??
    (pack.track?.tags
      ? resolveTag(pack.source, pack.track.tags).sha
      : resolveHead(pack.source));
  if (!SHA.test(target))
    throw new Error(`upstream head for ${name} is not a 40-hex sha: ${target}`);
  if (target === pack.ref) return { name, ref: target, changed: false };
  const copies = pack.localPaths.map(dir => readLocalTree(resolve(root, dir)));
  for (const [index, copy] of copies.entries()) {
    if (index > 0 && !sameTree(copies[0], copy)) {
      throw new Error(
        `${pack.localPaths[index]} differs from ${pack.localPaths[0]}; resolve every copy the same way first`
      );
    }
  }
  // A resolution must actually carry upstream: every line upstream added
  // since our base has to be in our copy, unless the resolver drops it on
  // purpose (--allow-drop) and says why in the PR. Only the pack's tracked
  // scope counts. The upstream VERSION is read either way, for the pin.
  let toVersion;
  {
    const scratch = mkdtempSync(join(tmpdir(), 'skill-packs-'));
    try {
      const trees = readTrees(
        pack.source,
        [pack.ref, target],
        pack.upstreamPath,
        scratch,
        {
          [pack.ref]: pack.basePath ?? pack.upstreamPath,
        }
      );
      const versionFile =
        pack.versionFile && trees[target].get(pack.versionFile);
      toVersion = versionFile?.data.toString('utf8').trim();
      const missing = allowDrop
        ? []
        : missingUpstreamLines(
            scopeTree(trees[pack.ref], pack.scope),
            copies[0],
            scopeTree(trees[target], pack.scope)
          );
      if (missing.length) {
        throw new Error(
          `${name}: the copy is missing ${missing.length} upstream line(s), first ${missing[0].file}:${missing[0].line} "${missing[0].text.slice(0, 80)}". Merge them, or pass --allow-drop and explain in the PR`
        );
      }
    } finally {
      rmSync(scratch, { recursive: true, force: true });
    }
  }
  const from = pack.ref;
  await updatePins(root, pack, target, toVersion);
  delete pack.basePath;
  delete pack.hold;
  pack.resolvedAt = now.toISOString().slice(0, 10);
  writeFileSync(manifestPath, formatManifest(manifest));
  return { name, from, ref: target, changed: true };
}

/** Upstream additions (base -> theirs) that `ours` does not contain. */
export function missingUpstreamLines(baseTree, oursTree, theirsTree) {
  const missing = [];
  for (const [file, entry] of theirsTree) {
    if (same(baseTree.get(file), entry) || isBinary(entry.data)) continue;
    const ours = oursTree.get(file);
    if (!ours) {
      missing.push({ file, line: 1, text: '(file missing from our copy)' });
      continue;
    }
    const have = new Set(
      ours.data
        .toString('utf8')
        .split('\n')
        .map(text => text.trim())
    );
    const baseText = baseTree.get(file)?.data.toString('utf8');
    for (const added of addedLines(baseText, entry.data.toString('utf8'))) {
      if (added.text.trim() && !have.has(added.text.trim()))
        missing.push({ file, ...added });
    }
  }
  return missing;
}

function sameTree(a, b) {
  if (a.size !== b.size) return false;
  for (const [file, entry] of a)
    if (!same(entry, b.get(file)) || entry.mode !== b.get(file).mode)
      return false;
  return true;
}
