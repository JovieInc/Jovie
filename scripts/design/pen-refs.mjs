#!/usr/bin/env node
/**
 * Resolve committed Pen reference stills for bound routes/surfaces (optional
 * for agents; required context for parity work). See
 * docs/design-system/INVARIANTS_TO_CODE.md.
 *
 *   pnpm design:pen-refs [--route /pricing ...] [--surface landing ...]
 *     [--changed-files FILE] [--base origin/main] [--require-lock] [--json]
 *     [--out FILE]
 *
 * - Merge-gate references: approved bindings in
 *   docs/design-system/pen-bindings.json (still SHA-256 verified).
 * - Golden Path references: docs/pen-stills/golden-path/manifest.json frames.
 *
 * Exit 0: ok, unlocked (no lock — ship invariants-first), or nothing UI-bound
 * changed. Exit 2: unlocked and --require-lock (parity workers only). Exit 1:
 * broken reference or bad arguments.
 *
 * Routes come from --route, --surface (Golden Path section prefix such as
 * `landing` or `checkout`), or the changed files (--changed-files, else
 * `git diff --name-only <base>...HEAD`).
 */
import { spawnSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  loadBindings,
  REPO_ROOT,
  routeState,
  routesForFiles,
  sha256File,
} from './pen-bindings-lib.mjs';

export const PEN_REFS_SCHEMA = 'jovie.pen-refs/v1';
export const GOLDEN_PATH_MANIFEST = 'docs/pen-stills/golden-path/manifest.json';

function bindingRefs(route, entry, root) {
  const stills = Object.entries(entry.viewports ?? {}).flatMap(
    ([viewport, frames]) =>
      frames.map(frame => {
        const path = join(root, frame.still);
        const present = existsSync(path);
        const actual = present ? sha256File(path) : null;
        return {
          viewport: Number(viewport),
          section: frame.section,
          penFile: frame.penFile,
          nodeId: frame.nodeId,
          still: frame.still,
          sha256: frame.sha256,
          ok: present && actual === frame.sha256,
          problem: !present
            ? 'still missing'
            : actual === frame.sha256
              ? null
              : `sha256 ${actual} != ${frame.sha256}`,
        };
      })
  );
  return {
    kind: 'merge-gate',
    route,
    locked: routeState(entry) === 'bound',
    enforced: entry.enforce === true,
    approved: entry.approved ?? null,
    stills,
  };
}

function goldenPathRefs(frames, root) {
  return frames.map(frame => ({
    kind: 'golden-path',
    route: frame.route ?? null,
    surface: frame.sectionId,
    nodeId: frame.penNodeId,
    viewport: frame.viewport,
    mode: frame.mode,
    still: frame.stillPath,
    stillOnDisk: existsSync(join(root, frame.stillPath)),
    locked:
      frame.status === 'active' && frame.penNodeId !== 'pending-no-design',
    status: frame.status,
  }));
}

/**
 * Pure resolver: which references cover the requested routes, surfaces or
 * changed files, and what verdict follows.
 */
export function resolvePenRefs({
  bindings,
  goldenPath,
  routes = [],
  surfaces = [],
  changedFiles = [],
  root = REPO_ROOT,
}) {
  const wanted = new Set(routes);
  for (const hit of routesForFiles(bindings, changedFiles))
    wanted.add(hit.route);
  const frames = goldenPath?.frames ?? [];
  const pickedFrames = frames.filter(
    frame =>
      wanted.has(frame.route) ||
      surfaces.some(
        s => frame.sectionId === s || frame.sectionId.startsWith(`${s}/`)
      )
  );
  for (const frame of pickedFrames) if (frame.route) wanted.add(frame.route);

  const refs = [];
  const missing = [];
  const broken = [];
  for (const route of [...wanted].sort()) {
    const entry = bindings.routes?.[route];
    const gp = goldenPathRefs(
      pickedFrames.filter(f => f.route === route),
      root
    );
    const gate = entry ? bindingRefs(route, entry, root) : null;
    if (gate) refs.push(gate);
    refs.push(...gp);
    if (gate?.locked)
      for (const still of gate.stills)
        if (!still.ok) broken.push(`${route} ${still.still}: ${still.problem}`);
    const anyLocked = Boolean(gate?.locked) || gp.some(r => r.locked);
    if (!anyLocked) missing.push(route);
  }
  for (const s of surfaces)
    if (
      !pickedFrames.some(
        f => f.sectionId === s || f.sectionId.startsWith(`${s}/`)
      )
    )
      missing.push(`surface:${s}`);
  const verdict = broken.length ? 'broken' : missing.length ? 'unlocked' : 'ok';
  return { schema: PEN_REFS_SCHEMA, verdict, refs, missing, broken };
}

/** Homepage Pen custody note when merge-gate or golden-path refs touch `/`. */
export function includesHomepagePenCustodyContext(result) {
  return result.refs.some(
    ref =>
      (ref.kind === 'merge-gate' && ref.route === '/') ||
      (ref.kind === 'golden-path' &&
        (ref.surface === 'landing/homepage' || ref.nodeId === 'cukwe'))
  );
}

export function formatPenRefs(result) {
  const lines = [];
  if (result.refs.length === 0 && result.missing.length === 0)
    return 'pen-refs: no Pen-bound route or surface affected.';
  for (const ref of result.refs) {
    if (ref.kind === 'merge-gate') {
      lines.push(
        `${ref.route}  ${ref.locked ? 'LOCKED' : 'no approved design'}${ref.enforced ? ' (Pen Diff enforced)' : ''}`
      );
      for (const s of ref.stills)
        lines.push(
          `  ${s.viewport} ${s.section}: ${s.still}${s.ok ? '' : `  BROKEN (${s.problem})`}`
        );
    } else {
      lines.push(
        `${ref.route ?? '-'}  golden-path ${ref.surface}  Pen node ${ref.nodeId} @${ref.viewport} ${ref.mode}  ${ref.locked ? 'ACTIVE' : ref.status.toUpperCase()}`
      );
      lines.push(
        `  ${ref.still}${ref.stillOnDisk ? '' : '  (export with scripts/invariants/pen-golden-path.mjs or take it from the prod-cert artifact)'}`
      );
    }
  }
  if (result.broken.length)
    lines.push(
      '',
      'Broken references (fix before any UI work):',
      ...result.broken.map(b => `  ${b}`)
    );
  if (result.missing.length)
    lines.push(
      '',
      'No locked Pen design (propose a PROPOSAL / frame in Pen; do not invent it in code):',
      ...result.missing.map(m => `  ${m}`)
    );
  if (result.verdict === 'ok')
    lines.push(
      '',
      'Optional: open stills when matching a locked binding; parity CI uses them.'
    );
  if (result.verdict === 'unlocked')
    lines.push(
      '',
      'No locked Pen design for affected routes. Invariants-first code may proceed;',
      'use --require-lock to fail closed for parity-only work.'
    );
  if (includesHomepagePenCustodyContext(result)) {
    lines.push(
      '',
      'Homepage Pen custody: edit jovie-homepage-live.pen (profile jovie-canonical).',
      'DSC-19 target frame cukwe: docs/design-system/pen-accepted/homepage.json + golden-path still.',
      'Pen Diff merge-gate stills: home-canonical-v3 in pen-bindings.json until Tim re-locks after hero ship.'
    );
  }
  return lines.join('\n');
}

function argList(argv, name) {
  const out = [];
  for (let i = 0; i < argv.length; i++)
    if (argv[i] === `--${name}` && argv[i + 1]) out.push(argv[++i]);
  return out;
}

function changedFromGit(base) {
  const r = spawnSync('git', ['diff', '--name-only', `${base}...HEAD`], {
    cwd: REPO_ROOT,
    encoding: 'utf8',
    maxBuffer: 64 * 1024 * 1024,
  });
  if (r.status !== 0) return null;
  return r.stdout.split('\n').filter(Boolean);
}

export function main(argv = process.argv.slice(2)) {
  const routes = argList(argv, 'route');
  const surfaces = argList(argv, 'surface');
  const changedFile = argList(argv, 'changed-files')[0];
  let changedFiles = [];
  if (changedFile) {
    changedFiles = readFileSync(changedFile, 'utf8')
      .split('\n')
      .filter(Boolean);
  } else if (routes.length === 0 && surfaces.length === 0) {
    const base = argList(argv, 'base')[0] ?? 'origin/main';
    const files = changedFromGit(base);
    if (!files) {
      console.error(
        `pen-refs: cannot diff against ${base}; pass --route, --surface or --changed-files`
      );
      return 1;
    }
    changedFiles = files;
  }
  const result = resolvePenRefs({
    bindings: loadBindings(),
    goldenPath: JSON.parse(
      readFileSync(join(REPO_ROOT, GOLDEN_PATH_MANIFEST), 'utf8')
    ),
    routes,
    surfaces,
    changedFiles,
  });
  const out = argList(argv, 'out')[0];
  if (out) {
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, `${JSON.stringify(result, null, 2)}\n`);
  }
  console.log(
    argv.includes('--json')
      ? JSON.stringify(result, null, 2)
      : formatPenRefs(result)
  );
  return exitCodeForPenRefsResult(result, argv.includes('--require-lock'));
}

export function exitCodeForPenRefsResult(result, requireLock = false) {
  if (result.verdict === 'broken') return 1;
  if (result.verdict === 'unlocked' && requireLock) return 2;
  return 0;
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  process.exitCode = main();
}
