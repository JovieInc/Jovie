#!/usr/bin/env node
// Skill pack freshness: keep every vendored third-party skill pack on its
// upstream's newest default-branch commit without losing Jovie's own edits.
//
// For each pack in scripts/skill-packs/packs.json:
//   base   = upstream at the pinned `ref` (what our copy was cut from)
//   ours   = our vendored copy (upstream + Jovie edits)
//   theirs = upstream at the newest default-branch commit, or the newest
//            release tag matching `track.tags` for packs that track releases
// A pack's `scope` (include/exclude globs) narrows the tracked files to a
// curated subset; everything else upstream is counted but never merged.
// Files upstream did not touch stay ours. Files only upstream touched take
// theirs. Files both touched go through `git merge-file`. Our own additions
// are kept. A pack moves only when every file merges cleanly and the upstream
// diff (base -> theirs) has no risky additions. Anything else is a verdict
// that needs a person or a repair agent, and the run exits 1 so the workflow's
// report-outcome step opens a repair issue: nothing goes stale silently.
//
// Upstream is read with plain git (github.com smart HTTP), never the REST API,
// so it spends no GITHUB_TOKEN budget. Upstream files are written into temp
// directories as data and never executed.
//
// Usage:
//   node scripts/skill-packs/freshness.mjs                 # report only
//   node scripts/skill-packs/freshness.mjs --apply         # move clean packs
//   node scripts/skill-packs/freshness.mjs --only gstack   # one pack
//   node scripts/skill-packs/freshness.mjs --resolved eve  # record a hand merge
//   node scripts/skill-packs/freshness.mjs --receipt out.json
// Rollback: revert the bump commit. packs.json keeps `previousRef` per pack.

import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from '../lib/child-process.mjs';
import { runCatalogDiscovery, summarizeCatalogs } from './catalog.mjs';
import { updatePins, validatePackPins } from './pins.mjs';
import { scanPromptInjectionAdvisories, scanUpstreamDelta } from './risk.mjs';

export { updatePins } from './pins.mjs';

import {
  isBinary,
  outermostSkillRoots,
  prepareTreeWrites,
  readLocalTree,
  readUpstreamTrees,
  resolveUpstreamHead,
  resolveUpstreamTag,
  SHA,
  same,
  scopeTree,
  writeTree,
} from './trees.mjs';

export const MANIFEST_PATH = 'scripts/skill-packs/packs.json';

function mergeText(ours, base, theirs, scratch) {
  const dir = mkdtempSync(join(scratch, 'merge-'));
  const o = join(dir, 'ours');
  const b = join(dir, 'base');
  const t = join(dir, 'theirs');
  writeFileSync(o, ours);
  writeFileSync(b, base ?? Buffer.alloc(0));
  writeFileSync(t, theirs);
  const result = spawnSync('git', ['merge-file', '-p', '--diff3', o, b, t], {
    encoding: 'buffer',
  });
  rmSync(dir, { recursive: true, force: true });
  // merge-file exits with the conflict count; negative (255) is an error.
  if (result.status === 0) return { clean: true, data: result.stdout };
  return { clean: false, conflicts: result.status ?? -1 };
}

/**
 * Three-way plan for one pack. Pure: takes trees, returns the merged tree and
 * a verdict. `fresh` = upstream path unchanged since base.
 */
export function planMerge({ baseTree, oursTree, theirsTree, scratch }) {
  const changes = [];
  const conflicts = [];
  const merged = new Map(oursTree);
  const names = new Set([...baseTree.keys(), ...theirsTree.keys()]);
  let upstreamChanged = false;
  for (const rel of [...names].sort()) {
    const b = baseTree.get(rel);
    const t = theirsTree.get(rel);
    const o = oursTree.get(rel);
    if (same(b, t) && b?.mode === t?.mode) continue;
    upstreamChanged = true;
    if (same(o, t)) continue; // we already have upstream's version
    if (same(o, b)) {
      // We never edited it: take upstream (add, change or delete).
      if (t) merged.set(rel, t);
      else merged.delete(rel);
      changes.push({
        file: rel,
        kind: !b ? 'added' : !t ? 'deleted' : 'updated',
      });
      continue;
    }
    // Both sides changed it.
    if (!t || !o || isBinary(t.data) || isBinary(o.data)) {
      conflicts.push({
        file: rel,
        reason: !t
          ? 'deleted-upstream-edited-here'
          : !o
            ? 'deleted-here-edited-upstream'
            : 'binary',
      });
      continue;
    }
    const result = mergeText(o.data, b?.data, t.data, scratch);
    if (result.clean) {
      merged.set(rel, { mode: t.mode, data: result.data });
      changes.push({ file: rel, kind: 'merged' });
    } else {
      conflicts.push({
        file: rel,
        reason: `${result.conflicts} conflicting hunk(s)`,
      });
    }
  }
  return { upstreamChanged, merged, changes, conflicts };
}

/**
 * packs.json as the repo formatter writes it: JSON.stringify expands every
 * array, while biome keeps a short string array on one line.
 */
export function formatManifest(manifest) {
  const text = JSON.stringify(manifest, null, 2);
  return `${text.replace(
    /\[\n\s*("(?:[^"\\\n]|\\.)*"(?:,\n\s*"(?:[^"\\\n]|\\.)*")*)\n\s*\]/g,
    (whole, items, offset) => {
      const inline = `[${items.split(/,\n\s*/).join(', ')}]`;
      const lineStart = text.lastIndexOf('\n', offset) + 1;
      const end = text[offset + whole.length] === ',' ? 1 : 0;
      return offset - lineStart + inline.length + end <= 80 ? inline : whole;
    }
  )}\n`;
}

function versionOf(tree, versionFile) {
  const file = versionFile && tree.get(versionFile);
  return file ? file.data.toString('utf8').trim() : undefined;
}

/**
 * Evaluate (and with apply, move) every pack. Returns the receipt.
 * @param {{
 *   root?: string,
 *   apply?: boolean,
 *   only?: string,
 *   now?: Date,
 *   resolveHead?: (source: string) => string,
 *   resolveTag?: (source: string, pattern: string) => {sha: string, tag: string},
 *   readTrees?: Function,
 *   readCatalog?: typeof import('./trees.mjs').readSkillCatalog,
 * }} [options]
 */
export async function runFreshness({
  root = process.cwd(),
  apply = false,
  only,
  now = new Date(),
  resolveHead = resolveUpstreamHead,
  resolveTag = resolveUpstreamTag,
  readTrees = readUpstreamTrees,
  readCatalog,
} = {}) {
  const manifestPath = resolve(root, MANIFEST_PATH);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const scratch = mkdtempSync(join(tmpdir(), 'skill-packs-'));
  const packs = [];
  let catalogs = [];
  const heads = new Map();
  const headFor = source => {
    if (!heads.has(source)) heads.set(source, resolveHead(source));
    return heads.get(source);
  };
  try {
    if (!only)
      catalogs = runCatalogDiscovery({
        root,
        packs: manifest.packs,
        scratch,
        resolveHead: headFor,
        readCatalog,
      });
    for (const pack of manifest.packs) {
      if (only && pack.name !== only) continue;
      const record = { name: pack.name, source: pack.source, ref: pack.ref };
      packs.push(record);
      try {
        const catalogError = catalogs.find(
          c => c.status === 'error' && (!c.root || c.source === pack.source)
        );
        if (catalogError)
          throw new Error(`catalog unavailable: ${catalogError.detail}`);
        if (!SHA.test(pack.ref ?? '')) {
          record.status = 'unpinned';
          record.detail =
            'packs.json has no 40-hex base ref, so a three-way merge is impossible';
          continue;
        }
        await validatePackPins(root, pack, { verifyContent: true });
        const oursTree = readLocalTree(resolve(root, pack.localPaths[0]));
        if (!oursTree.size)
          throw new Error(`${pack.localPaths[0]} is missing or empty`);
        for (const extra of pack.localPaths.slice(1)) {
          const copy = readLocalTree(resolve(root, extra));
          const drift = [
            ...new Set([...copy.keys(), ...oursTree.keys()]),
          ].filter(
            rel =>
              !same(copy.get(rel), oursTree.get(rel)) ||
              copy.get(rel)?.mode !== oursTree.get(rel)?.mode
          );
          if (drift.length)
            throw new Error(
              `${extra} differs from ${pack.localPaths[0]} (${drift.slice(0, 3).join(', ')})`
            );
        }
        let head;
        if (pack.track?.tags) {
          const newest = resolveTag(pack.source, pack.track.tags);
          head = newest.sha;
          record.tag = newest.tag;
        } else head = headFor(pack.source);
        record.head = head;
        if (head === pack.ref) {
          record.status = 'fresh';
          continue;
        }
        // A reviewed hold expires on its date or when the reviewed content changes.
        const today = now.toISOString().slice(0, 10);
        const activeHold = pack.hold?.reviewBy >= today ? pack.hold : undefined;
        if (activeHold?.head === head) {
          record.status = 'held';
          record.detail = `held until ${pack.hold.reviewBy}: ${pack.hold.reason}`;
          continue;
        }
        const refs = [pack.ref, head];
        if (activeHold && SHA.test(activeHold.head)) refs.push(activeHold.head);
        const trees = readTrees(pack.source, refs, pack.upstreamPath, scratch, {
          [pack.ref]: pack.basePath ?? pack.upstreamPath,
        });
        const fullBase = trees[pack.ref];
        const fullTheirs = trees[head];
        const reviewed = activeHold && trees[activeHold.head];
        if (
          fullTheirs.size > 0 &&
          reviewed?.size === fullTheirs.size &&
          [...fullTheirs].every(([file, entry]) => {
            const prior = reviewed.get(file);
            return prior?.mode === entry.mode && same(prior, entry);
          })
        ) {
          record.status = 'held';
          record.detail = `reviewed tree unchanged, held until ${activeHold.reviewBy}: ${activeHold.reason}`;
          continue;
        }
        if (pack.hold) record.holdLapsed = pack.hold;
        if (fullTheirs.size === 0) {
          record.status = 'moved';
          const leaf = (pack.basePath ?? pack.upstreamPath).split('/').pop();
          const hints = (fullTheirs.candidates?.() ?? []).filter(dir => {
            const name = dir.split('/').pop();
            return (
              name === pack.name || name === leaf || leaf.endsWith(`-${name}`)
            );
          });
          record.detail =
            `upstream no longer has ${pack.upstreamPath || '/'} at ${head.slice(0, 12)}` +
            (hints.length
              ? `; set upstreamPath to ${hints.join(' or ')} and basePath to the old path`
              : '');
          continue;
        }
        const baseTree = scopeTree(fullBase, pack.scope);
        const theirsTree = scopeTree(fullTheirs, pack.scope);
        const removedSkills = outermostSkillRoots(
          [...baseTree.keys()]
            .filter(path => path === 'SKILL.md' || path.endsWith('/SKILL.md'))
            .map(path =>
              path === 'SKILL.md' ? '' : path.slice(0, -'/SKILL.md'.length)
            )
        )
          .map(path => (path ? `${path}/SKILL.md` : 'SKILL.md'))
          .filter(path => !theirsTree.has(path));
        if (removedSkills.length) {
          record.status = 'moved';
          record.detail = `upstream removed admitted skill entrypoints: ${removedSkills.join(', ')}; review the pack scope before deleting local guidance`;
          continue;
        }
        if (pack.scope) {
          if (theirsTree.size === 0)
            throw new Error(
              `scope matches no upstream file at ${head.slice(0, 12)}; fix scope in ${MANIFEST_PATH}`
            );
          // Upstream changes we chose not to track, counted so the subset's
          // edge stays visible in every receipt.
          record.outOfScope = [
            ...new Set([...fullBase.keys(), ...fullTheirs.keys()]),
          ].filter(
            rel =>
              !theirsTree.has(rel) &&
              !baseTree.has(rel) &&
              !same(fullBase.get(rel), fullTheirs.get(rel))
          ).length;
        }
        const plan = planMerge({ baseTree, oursTree, theirsTree, scratch });
        record.fromVersion =
          versionOf(fullBase, pack.versionFile) ?? pack.upstreamVersion;
        record.toVersion =
          versionOf(fullTheirs, pack.versionFile) ?? record.tag;
        record.changes = plan.changes.length;
        if (plan.conflicts.length === 0 && plan.changes.length === 0) {
          // Nothing under our path needs to move: either upstream left it
          // alone, or we already carry every upstream change.
          record.status = 'fresh';
          record.detail = plan.upstreamChanged
            ? 'our copy already carries every upstream change'
            : 'no upstream change under the vendored path';
          continue;
        }
        const risks = scanUpstreamDelta(baseTree, theirsTree);
        const advisories = scanPromptInjectionAdvisories(baseTree, theirsTree);
        if (advisories.length) record.promptInjectionAdvisories = advisories;
        if (plan.conflicts.length) {
          record.status = 'conflict';
          record.conflicts = plan.conflicts;
        }
        if (risks.length) {
          record.status = record.status ?? 'risk';
          record.risks = risks;
        }
        if (record.status) continue;
        const writes = prepareTreeWrites(root, pack.localPaths, plan.merged);
        record.status = 'bumpable';
        if (apply) {
          for (const { absolute, before } of writes)
            writeTree(absolute, before, plan.merged);
          await updatePins(root, pack, head, record.toVersion);
          delete pack.basePath;
          delete pack.hold;
          record.status = 'bumped';
          record.changedFiles = plan.changes.map(
            change => `${change.kind} ${change.file}`
          );
        }
      } catch (error) {
        record.status = 'error';
        record.detail = error.message;
      }
    }
    if (apply && packs.some(pack => pack.status === 'bumped')) {
      writeFileSync(manifestPath, formatManifest(manifest));
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  const needsAttention = packs.filter(
    pack => !['fresh', 'held', 'bumpable', 'bumped'].includes(pack.status)
  );
  return {
    schema: 'jovie-skill-pack-freshness/v1',
    ok:
      needsAttention.length === 0 && catalogs.every(c => c.status === 'fresh'),
    checkedAt: now.toISOString(),
    changed: packs.some(pack => pack.status === 'bumped'),
    packs,
    catalogs,
    references: manifest.references ?? [],
  };
}

export function summarize(receipt) {
  const lines = [
    '## Skill pack freshness',
    '',
    '| Pack | Status | From | To | Detail |',
    '|---|---|---|---|---|',
  ];
  for (const pack of receipt.packs) {
    const parts = [];
    if (pack.detail) parts.push(pack.detail);
    if (pack.conflicts) {
      parts.push(
        `${pack.conflicts.length} conflicting file(s): ${pack.conflicts
          .slice(0, 5)
          .map(c => c.file)
          .join(', ')}`
      );
    }
    if (pack.risks) {
      const byRule = {};
      for (const risk of pack.risks)
        byRule[risk.rule] = (byRule[risk.rule] ?? 0) + 1;
      const first = pack.risks[0];
      parts.push(
        `risky additions ${Object.entries(byRule)
          .map(([rule, n]) => `${rule} x${n}`)
          .join(
            ', '
          )} (first: ${first.file}${first.line ? `:${first.line}` : ''})`
      );
    }
    if (pack.outOfScope)
      parts.push(
        `${pack.outOfScope} upstream change(s) outside the tracked scope`
      );
    const detail = parts.join('; ');
    lines.push(
      `| ${pack.name} | ${pack.status} | ${pack.fromVersion ?? pack.ref?.slice(0, 12) ?? ''} | ${pack.toVersion ?? pack.head?.slice(0, 12) ?? ''} | ${detail} |`
    );
  }
  return `${lines.join('\n')}\n${summarizeCatalogs(receipt.catalogs)}`;
}

function parseArgs(argv) {
  const args = { apply: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--apply') args.apply = true;
    else if (argv[i] === '--only') args.only = argv[++i];
    else if (argv[i] === '--receipt') args.receipt = argv[++i];
    else if (argv[i] === '--resolved') args.resolved = argv[++i];
    else if (argv[i] === '--head') args.head = argv[++i];
    else if (argv[i] === '--allow-drop') args.allowDrop = true;
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.resolved) {
    const { recordResolution } = await import('./resolve.mjs');
    const result = await recordResolution({
      name: args.resolved,
      head: args.head,
      allowDrop: args.allowDrop,
    });
    process.stdout.write(`${JSON.stringify(result)}\n`);
    return;
  }
  const receipt = await runFreshness({ apply: args.apply, only: args.only });
  if (args.receipt)
    writeFileSync(args.receipt, `${JSON.stringify(receipt, null, 2)}\n`);
  process.stdout.write(summarize(receipt));
  if (process.env.GITHUB_OUTPUT) {
    const bumped = receipt.packs
      .filter(pack => pack.status === 'bumped')
      .map(pack => pack.name);
    writeFileSync(
      process.env.GITHUB_OUTPUT,
      `changed=${receipt.changed}\npacks=${bumped.join(',')}\n`,
      { flag: 'a' }
    );
  }
  // A clean bump is success even when another pack needs attention, so the
  // PR still opens; the attention verdict fails the follow-up step instead.
  if (!receipt.ok && !args.apply) process.exitCode = 1;
  if (!receipt.ok && args.apply && process.env.GITHUB_OUTPUT) {
    writeFileSync(process.env.GITHUB_OUTPUT, 'attention=true\n', { flag: 'a' });
  } else if (!receipt.ok) process.exitCode = 1;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  main().catch(error => {
    console.error(error.stack ?? error.message);
    process.exitCode = 1;
  });
}
