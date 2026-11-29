#!/usr/bin/env node
// Skill pack freshness: keep every vendored third-party skill pack on its
// upstream's newest default-branch commit without losing Jovie's own edits.
//
// For each pack in scripts/skill-packs/packs.json:
//   base   = upstream at the pinned `ref` (what our copy was cut from)
//   ours   = our vendored copy (upstream + Jovie edits)
//   theirs = upstream at the newest default-branch commit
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
//   node scripts/skill-packs/freshness.mjs --receipt out.json
// Rollback: revert the bump commit. packs.json keeps `previousRef` per pack.

import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, relative, resolve, sep } from 'node:path';
import { pathToFileURL } from 'node:url';
import { spawnSync } from '../lib/child-process.mjs';

export const MANIFEST_PATH = 'scripts/skill-packs/packs.json';
const SHA = /^[a-f0-9]{40}$/;

/**
 * Additions to a third-party pack that a bot must not land on its own. Each
 * hit holds the bump for review; the receipt names file, line and rule.
 */
export const RISK_RULES = Object.freeze([
  { id: 'pipe-to-shell', re: /\b(curl|wget)\b[^\n|]*\|\s*(sudo\s+)?(ba|z)?sh\b/i },
  { id: 'remote-eval', re: /\beval\s*\(?\s*["'`$]?\(?\s*(curl|wget)\b/i },
  { id: 'base64-exec', re: /base64\s+(-d|--decode)[^\n]*\|\s*(ba|z)?sh\b/i },
  { id: 'rm-root', re: /\brm\s+-rf?\s+(\/|~|\$HOME)(\s|$)/ },
  { id: 'secret-read', re: /(\.ssh\/id_|\.aws\/credentials|\.npmrc|\.netrc|GITHUB_TOKEN|ANTHROPIC_API_KEY|OPENAI_API_KEY)/ },
  { id: 'override-instructions', re: /\b(ignore|disregard)\s+(all\s+|any\s+)?(previous|prior|above|system)\s+(instructions|prompts?)\b/i },
  { id: 'skip-permissions', re: /--dangerously-skip-permissions|bypassPermissions|--yolo\b/ },
  { id: 'global-install', re: /\b(npm|pnpm|bun)\s+(i|install|add)\s+(-g|--global)\b/ },
  // A skill that tells agents to ignore its own text and take instructions
  // from a live CLI or URL moves its guidance outside our pin and review.
  { id: 'runtime-instructions', re: /\b(do not|don't|never)\s+follow\b[^\n]*\binstructions\b[^\n]*\bthis file\b/i },
]);

/** Files a pack may not add at all (Uber blocks .mcp.json in skills too). */
export const BLOCKED_NEW_FILES = Object.freeze([
  /(^|\/)\.mcp\.json$/,
  /(^|\/)\.claude\/settings(\.local)?\.json$/,
  /(^|\/)\.codex\/(config\.toml|hooks\.json)$/,
  /(^|\/)\.github\/workflows\//,
]);

function git(args, options = {}) {
  const result = spawnSync('git', args, { encoding: 'buffer', ...options });
  if (result.status !== 0) {
    const stderr = result.stderr ? result.stderr.toString().trim() : '';
    throw new Error(`git ${args.join(' ')} failed: ${stderr}`);
  }
  return result.stdout;
}

/** Newest default-branch commit of a public GitHub repo, via git ls-remote. */
export function resolveUpstreamHead(source) {
  const out = git(['ls-remote', `https://github.com/${source}.git`, 'HEAD'], {
    timeout: 60_000,
  }).toString();
  const sha = out.split(/\s+/)[0];
  if (!SHA.test(sha)) throw new Error(`${source}: no HEAD from ls-remote`);
  return sha;
}

/**
 * Read `path` of `source` at each commit into memory: rel -> {mode, data}.
 * One shallow fetch per commit into a scratch repo; nothing is checked out.
 */
export function readUpstreamTrees(source, shas, path, scratch, paths = {}) {
  const repo = join(scratch, source.replace('/', '__'));
  if (!existsSync(repo)) {
    mkdirSync(repo, { recursive: true });
    git(['init', '-q', repo]);
  }
  const trees = {};
  for (const sha of new Set(shas)) {
    git(['-C', repo, 'fetch', '-q', '--depth', '1', `https://github.com/${source}.git`, sha], {
      timeout: 300_000,
    });
    trees[sha] = readGitTree(repo, sha, paths[sha] ?? path);
    trees[sha].candidates = () => skillDirsIn(repo, sha);
  }
  return trees;
}

/** Every directory holding a SKILL.md at `sha`, for a moved-path hint. */
function skillDirsIn(repo, sha) {
  return git(['-C', repo, 'ls-tree', '-r', '--name-only', sha])
    .toString()
    .split('\n')
    .filter(name => name.endsWith('/SKILL.md'))
    .map(name => name.slice(0, -'/SKILL.md'.length));
}

function readGitTree(repo, sha, path) {
  const prefix = path ? `${path.replace(/\/$/, '')}/` : '';
  const listing = git(['-C', repo, 'ls-tree', '-r', '-z', sha, '--', ...(path ? [path] : [])]).toString();
  const files = new Map();
  for (const line of listing.split('\0').filter(Boolean)) {
    const [meta, name] = line.split('\t');
    const [mode, type, object] = meta.split(' ');
    if (type !== 'blob') continue; // submodules are not vendored
    if (!name.startsWith(prefix) && prefix) continue;
    const rel = name.slice(prefix.length);
    const data = git(['-C', repo, 'cat-file', 'blob', object]);
    files.set(rel, { mode, data });
  }
  return files;
}

/** Our vendored copy: rel -> {mode, data}. */
export function readLocalTree(dir) {
  const files = new Map();
  if (!existsSync(dir)) return files;
  (function walk(absolute) {
    for (const entry of readdirSync(absolute, { withFileTypes: true })) {
      if (entry.name === '.git' || entry.name === 'node_modules') continue;
      const full = join(absolute, entry.name);
      if (entry.isDirectory()) walk(full);
      else if (entry.isFile()) {
        const executable = (statSync(full).mode & 0o111) !== 0;
        files.set(relative(dir, full).split(sep).join('/'), {
          mode: executable ? '100755' : '100644',
          data: readFileSync(full),
        });
      }
    }
  })(dir);
  return files;
}

const same = (a, b) =>
  a === b || (a !== undefined && b !== undefined && Buffer.compare(a.data, b.data) === 0);

function isBinary(buffer) {
  return buffer.subarray(0, 8000).includes(0);
}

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

/** Lines `theirs` adds over `base`, with 1-based line numbers in theirs. */
export function addedLines(base, theirs) {
  const before = new Set((base ?? '').split('\n'));
  return theirs
    .split('\n')
    .map((text, index) => ({ line: index + 1, text }))
    .filter(entry => !before.has(entry.text));
}

/** Risky additions in the upstream delta base -> theirs. */
export function scanUpstreamDelta(baseTree, theirsTree) {
  const risks = [];
  for (const [rel, file] of theirsTree) {
    const previous = baseTree.get(rel);
    if (same(previous, file) && previous.mode === file.mode) continue;
    if (!previous && BLOCKED_NEW_FILES.some(re => re.test(rel))) {
      risks.push({ file: rel, rule: 'blocked-file' });
      continue;
    }
    if (file.mode === '100755' && previous?.mode !== '100755') {
      risks.push({ file: rel, rule: 'new-executable' });
    }
    if (isBinary(file.data)) {
      risks.push({ file: rel, rule: 'binary-change' });
      continue;
    }
    const added = addedLines(previous ? previous.data.toString('utf8') : '', file.data.toString('utf8'));
    for (const { line, text } of added) {
      for (const rule of RISK_RULES) {
        if (rule.re.test(text)) risks.push({ file: rel, line, rule: rule.id });
      }
    }
  }
  return risks;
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
      changes.push({ file: rel, kind: !b ? 'added' : !t ? 'deleted' : 'updated' });
      continue;
    }
    // Both sides changed it.
    if (!t || !o || isBinary(t.data) || isBinary(o.data)) {
      conflicts.push({ file: rel, reason: !t ? 'deleted-upstream-edited-here' : !o ? 'deleted-here-edited-upstream' : 'binary' });
      continue;
    }
    const result = mergeText(o.data, b?.data, t.data, scratch);
    if (result.clean) {
      merged.set(rel, { mode: t.mode, data: result.data });
      changes.push({ file: rel, kind: 'merged' });
    } else {
      conflicts.push({ file: rel, reason: `${result.conflicts} conflicting hunk(s)` });
    }
  }
  return { upstreamChanged, merged, changes, conflicts };
}

function writeTree(dir, before, after) {
  for (const rel of before.keys()) {
    if (!after.has(rel)) rmSync(join(dir, rel), { force: true });
  }
  for (const [rel, file] of after) {
    const previous = before.get(rel);
    if (same(previous, file) && previous?.mode === file.mode) continue;
    const target = join(dir, rel);
    mkdirSync(dirname(target), { recursive: true });
    writeFileSync(target, file.data);
    chmodSync(target, file.mode === '100755' ? 0o755 : 0o644);
  }
}

function versionOf(tree, versionFile) {
  const file = versionFile && tree.get(versionFile);
  return file ? file.data.toString('utf8').trim() : undefined;
}

async function updatePins(root, pack, newRef, newVersion) {
  const lockPath = resolve(root, 'skills-lock.json');
  if (pack.lockName && existsSync(lockPath)) {
    const { computeSkillFolderHash } = await import('../skill-governance-guard.mjs');
    const lock = JSON.parse(readFileSync(lockPath, 'utf8'));
    const entry = lock.skills?.[pack.lockName];
    if (entry) {
      if (entry.ref) entry.ref = newRef;
      entry.computedHash = computeSkillFolderHash(resolve(root, pack.localPaths[0]));
      writeFileSync(lockPath, `${JSON.stringify(lock, null, 2)}\n`);
    }
  }
  // The governance guard pins approved Vercel refs as literals; move the
  // literal in the same commit so the allowlist stays explicit in the diff.
  const guardPath = resolve(root, 'scripts/skill-governance-guard.mjs');
  const guard = readFileSync(guardPath, 'utf8');
  if (guard.includes(`ref: '${pack.ref}'`)) {
    // Only the block for this skill's source/path moves; another skill on the
    // same old ref keeps its own literal until its own bump.
    const pattern = new RegExp(
      `(ref: ')${pack.ref}(',\\n\\s*skillPath: '${pack.upstreamPath}/SKILL\\.md')`
    );
    writeFileSync(guardPath, guard.replace(pattern, `$1${newRef}$2`));
  }
  pack.previousRef = pack.ref;
  pack.ref = newRef;
  if (newVersion) pack.upstreamVersion = newVersion;
}

/** Evaluate (and with apply, move) every pack. Returns the receipt. */
export async function runFreshness({ root = process.cwd(), apply = false, only, now = new Date(), resolveHead = resolveUpstreamHead, readTrees = readUpstreamTrees } = {}) {
  const manifestPath = resolve(root, MANIFEST_PATH);
  const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
  const scratch = mkdtempSync(join(tmpdir(), 'skill-packs-'));
  const packs = [];
  try {
    for (const pack of manifest.packs) {
      if (only && pack.name !== only) continue;
      const record = { name: pack.name, source: pack.source, ref: pack.ref };
      packs.push(record);
      try {
        if (!SHA.test(pack.ref ?? '')) {
          record.status = 'unpinned';
          record.detail = 'packs.json has no 40-hex base ref, so a three-way merge is impossible';
          continue;
        }
        const head = resolveHead(pack.source);
        record.head = head;
        if (head === pack.ref) {
          record.status = 'fresh';
          continue;
        }
        // A reviewed hold: someone read this exact upstream head and chose
        // not to take it yet. It lapses on its date or when upstream moves.
        const today = now.toISOString().slice(0, 10);
        if (pack.hold?.head === head && pack.hold.reviewBy >= today) {
          record.status = 'held';
          record.detail = `held until ${pack.hold.reviewBy}: ${pack.hold.reason}`;
          continue;
        }
        if (pack.hold) record.holdLapsed = pack.hold;
        const trees = readTrees(pack.source, [pack.ref, head], pack.upstreamPath, scratch, {
          [pack.ref]: pack.basePath ?? pack.upstreamPath,
        });
        const baseTree = trees[pack.ref];
        const theirsTree = trees[head];
        if (theirsTree.size === 0) {
          record.status = 'moved';
          const leaf = (pack.basePath ?? pack.upstreamPath).split('/').pop();
          const hints = (theirsTree.candidates?.() ?? []).filter(dir => {
            const name = dir.split('/').pop();
            return name === pack.name || name === leaf || leaf.endsWith(`-${name}`);
          });
          record.detail = `upstream no longer has ${pack.upstreamPath || '/'} at ${head.slice(0, 12)}`
            + (hints.length ? `; set upstreamPath to ${hints.join(' or ')} and basePath to the old path` : '');
          continue;
        }
        const oursTree = readLocalTree(resolve(root, pack.localPaths[0]));
        for (const extra of pack.localPaths.slice(1)) {
          const copy = readLocalTree(resolve(root, extra));
          const drift = [...new Set([...copy.keys(), ...oursTree.keys()])].filter(rel => !same(copy.get(rel), oursTree.get(rel)));
          if (drift.length) throw new Error(`${extra} differs from ${pack.localPaths[0]} (${drift.slice(0, 3).join(', ')})`);
        }
        const plan = planMerge({ baseTree, oursTree, theirsTree, scratch });
        record.fromVersion = versionOf(baseTree, pack.versionFile) ?? pack.upstreamVersion;
        record.toVersion = versionOf(theirsTree, pack.versionFile);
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
        if (plan.conflicts.length) {
          record.status = 'conflict';
          record.conflicts = plan.conflicts;
        }
        if (risks.length) {
          record.status = record.status ?? 'risk';
          record.risks = risks;
        }
        if (record.status) continue;
        record.status = 'bumpable';
        if (apply) {
          for (const dir of pack.localPaths) {
            const absolute = resolve(root, dir);
            writeTree(absolute, readLocalTree(absolute), plan.merged);
          }
          await updatePins(root, pack, head, record.toVersion);
          delete pack.basePath;
          delete pack.hold;
          record.status = 'bumped';
          record.changedFiles = plan.changes.map(change => `${change.kind} ${change.file}`);
        }
      } catch (error) {
        record.status = 'error';
        record.detail = error.message;
      }
    }
    if (apply && packs.some(pack => pack.status === 'bumped')) {
      writeFileSync(manifestPath, `${JSON.stringify(manifest, null, 2)}\n`);
    }
  } finally {
    rmSync(scratch, { recursive: true, force: true });
  }
  const needsAttention = packs.filter(pack => !['fresh', 'held', 'bumpable', 'bumped'].includes(pack.status));
  return {
    schema: 'jovie-skill-pack-freshness/v1',
    ok: needsAttention.length === 0,
    checkedAt: now.toISOString(),
    changed: packs.some(pack => pack.status === 'bumped'),
    packs,
    references: manifest.references ?? [],
  };
}

export function summarize(receipt) {
  const lines = ['## Skill pack freshness', '', '| Pack | Status | From | To | Detail |', '|---|---|---|---|---|'];
  for (const pack of receipt.packs) {
    const parts = [];
    if (pack.detail) parts.push(pack.detail);
    if (pack.conflicts) {
      parts.push(`${pack.conflicts.length} conflicting file(s): ${pack.conflicts.slice(0, 5).map(c => c.file).join(', ')}`);
    }
    if (pack.risks) {
      const byRule = {};
      for (const risk of pack.risks) byRule[risk.rule] = (byRule[risk.rule] ?? 0) + 1;
      const first = pack.risks[0];
      parts.push(`risky additions ${Object.entries(byRule).map(([rule, n]) => `${rule} x${n}`).join(', ')} (first: ${first.file}${first.line ? `:${first.line}` : ''})`);
    }
    const detail = parts.join('; ');
    lines.push(`| ${pack.name} | ${pack.status} | ${pack.fromVersion ?? pack.ref?.slice(0, 12) ?? ''} | ${pack.toVersion ?? pack.head?.slice(0, 12) ?? ''} | ${detail} |`);
  }
  return `${lines.join('\n')}\n`;
}

function parseArgs(argv) {
  const args = { apply: false };
  for (let i = 0; i < argv.length; i += 1) {
    if (argv[i] === '--apply') args.apply = true;
    else if (argv[i] === '--only') args.only = argv[++i];
    else if (argv[i] === '--receipt') args.receipt = argv[++i];
    else throw new Error(`unknown argument ${argv[i]}`);
  }
  return args;
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  const receipt = await runFreshness({ apply: args.apply, only: args.only });
  if (args.receipt) writeFileSync(args.receipt, `${JSON.stringify(receipt, null, 2)}\n`);
  process.stdout.write(summarize(receipt));
  if (process.env.GITHUB_OUTPUT) {
    const bumped = receipt.packs.filter(pack => pack.status === 'bumped').map(pack => pack.name);
    writeFileSync(process.env.GITHUB_OUTPUT, `changed=${receipt.changed}\npacks=${bumped.join(',')}\n`, { flag: 'a' });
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
