#!/usr/bin/env node
// @queue-drift-baseline {"baseline":"docs/product/golden-path-funnel-baseline.json","semantic":"combine-safe"}
/**
 * Golden Path funnel map guard.
 *
 * docs/product/golden-path-funnel.json lists every step from first touch to
 * paying customer and the post-payment promise outcomes, each measured on:
 *   works      a deterministic green/red proof (red never reaches production);
 *   looksGood  the Golden Path Pen frame section ids (manifest.json) its
 *              screenshot is compared with; penNodeId pending-no-design while
 *              no frame exists. A miss opens a design fix, never blocks;
 *   conversion the analytics event that marks completing the step.
 *
 * Markers not built yet are null and sit in
 * docs/product/golden-path-funnel-baseline.json, which can only shrink.
 *
 *   --check   (default) the ratchet: every reference must resolve, no gap may
 *             be missing from the baseline, no baseline entry may outlive its
 *             gap, and against the merge base the baseline may not grow and a
 *             new step must ship with all three markers.
 *   --strict  also fails on any gap at all (the end state; exits non-zero today).
 *   --json    machine-readable output.
 *   --markdown  the coverage table as Markdown (for PR bodies).
 *
 * Usage: node scripts/golden-path-funnel.mjs [--check] [--strict] [--json] [--markdown] [--base <ref>]
 */
import { execFileSync } from 'node:child_process';
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const MAP_PATH = 'docs/product/golden-path-funnel.json';
export const BASELINE_PATH = 'docs/product/golden-path-funnel-baseline.json';
export const OUTCOME_PATH = 'docs/product/outcome-coverage.json';
export const STEP_SCOPE_PATH = 'docs/pen-stills/golden-path/step-scope.json';
export const PEN_MANIFEST_PATH = 'docs/pen-stills/golden-path/manifest.json';
export const SIGNUP_FUNNEL_PATH = 'apps/web/lib/analytics/signup-funnel.ts';
export const ALLOWLIST_PATH = 'apps/web/lib/server-analytics-allowlist.ts';
export const SCHEMA = 'jovie.golden-path-funnel/v1';
export const BASELINE_SCHEMA = 'jovie.golden-path-funnel-baseline/v1';
export const MARKERS = Object.freeze(['works', 'looksGood', 'conversion']);
export const RUN_KINDS = Object.freeze([
  'ci',
  'staging-gate',
  'prod-postdeploy',
  'nightly',
  'dogfood',
]);
export const CONVERSION_KINDS = Object.freeze([
  'funnel-step',
  'client-event',
  'server-event',
  'route',
]);

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

/**
 * Funnel steps from the SIGNUP_FUNNEL_STEPS literal, as `funnel/step`.
 * @param {string} source
 */
export function parseFunnelSteps(source) {
  const block = /SIGNUP_FUNNEL_STEPS\s*=\s*\{([\s\S]*?)\n\}\s*as const/u.exec(
    source
  );
  if (!block) return [];
  const names = [];
  for (const m of block[1].matchAll(/(\w+)\s*:\s*\[([\s\S]*?)\]\s*,?/gu)) {
    for (const s of m[2].matchAll(/['"]([a-z0-9_]+)['"]/gu)) {
      names.push(`${m[1]}/${s[1]}`);
    }
  }
  return names;
}

/** Every quoted event name in the server analytics callsite inventory. @param {string} source */
export function parseServerEvents(source) {
  const events = new Set();
  for (const m of source.matchAll(/events:\s*\[([\s\S]*?)\]/gu)) {
    for (const s of m[1].matchAll(/['"]([a-z0-9_]+)['"]/gu)) events.add(s[1]);
  }
  return events;
}

/** @param {string} name @param {string[]} sources */
export function hasClientEvent(name, sources) {
  const re = new RegExp(`\\btrack\\w*\\(\\s*['"\`]${name}['"\`]`, 'u');
  return sources.some(source => re.test(source));
}

/**
 * Is this marker covered, and if not, why. Reasons are for the table and the
 * baseline review, never parsed.
 * @returns {{ ok: boolean, reason?: string }}
 */
export function markerState(step, marker, ctx) {
  if (marker === 'works') {
    const works = step.works;
    if (!works) return { ok: false, reason: 'no proof yet' };
    const hasProofs = (works.proofs ?? []).length > 0;
    let actionOk = false;
    if (works.action) {
      const action = ctx.outcomeActions.get(works.action);
      actionOk = Boolean(action?.checks?.length);
    }
    if (hasProofs || actionOk) return { ok: true };
    return {
      ok: false,
      reason: works.action
        ? `outcome action ${works.action} has no check`
        : 'no proof yet',
    };
  }
  if (marker === 'looksGood') {
    const look = step.looksGood;
    if (!look) return { ok: false, reason: 'no Pen frame' };
    const ids = look.sectionIds ?? [];
    if (!ids.length) return { ok: false, reason: 'no Pen design yet' };
    for (const id of ids) {
      const frame = ctx.frames.get(id);
      if (
        !frame ||
        frame.status !== 'active' ||
        /^pending/u.test(frame.penNodeId)
      )
        return { ok: false, reason: `frame ${id} has no active Pen design` };
    }
    return { ok: true };
  }
  return step.conversion
    ? { ok: true }
    : { ok: false, reason: 'no conversion event' };
}

/** @param {{ steps: any[] }} map */
export function computeGaps(map, ctx) {
  const gaps = { works: [], looksGood: [], conversion: [] };
  for (const step of map.steps) {
    for (const marker of MARKERS) {
      if (!markerState(step, marker, ctx).ok) gaps[marker].push(step.id);
    }
  }
  return gaps;
}

/**
 * Structural and reference checks. Every reference a step makes must resolve,
 * so a renamed test, event or capture fails here instead of rotting.
 */
export function validateMap(map, ctx) {
  const errors = [];
  if (map.schema !== SCHEMA)
    errors.push(`schema must be ${SCHEMA}, got ${map.schema}`);
  if (!Array.isArray(map.steps) || map.steps.length === 0) {
    errors.push('steps must be a non-empty array');
    return errors;
  }
  const ids = new Set();
  for (const step of map.steps) {
    const where = `step ${step.id ?? '(no id)'}`;
    if (!step.id || !/^[a-z0-9-]+$/u.test(step.id))
      errors.push(`${where}: id must be kebab-case`);
    if (ids.has(step.id)) errors.push(`${where}: duplicate id`);
    ids.add(step.id);
    if (!step.name) errors.push(`${where}: name is required`);
    if (!step.surface) errors.push(`${where}: surface is required`);
    if (typeof step.paidOnly !== 'boolean')
      errors.push(`${where}: paidOnly must be true or false`);
    for (const marker of MARKERS) {
      if (!(marker in step))
        errors.push(`${where}: ${marker} must be present (null when unbuilt)`);
    }

    const works = step.works;
    if (works) {
      if (works.action && !ctx.outcomeActions.has(works.action))
        errors.push(
          `${where}: works.action ${works.action} is not in ${OUTCOME_PATH}`
        );
      for (const proof of works.proofs ?? []) {
        if (!RUN_KINDS.includes(proof.runsOn))
          errors.push(
            `${where}: proof runsOn "${proof.runsOn}" must be one of ${RUN_KINDS.join(', ')}`
          );
        const source = proof.file ? ctx.readFile(proof.file) : null;
        if (source === null)
          errors.push(`${where}: proof file ${proof.file} does not exist`);
        else if (!proof.test || !source.includes(proof.test))
          errors.push(
            `${where}: proof test "${proof.test}" is not in ${proof.file}`
          );
      }
      if (!works.action && !(works.proofs ?? []).length)
        errors.push(`${where}: works has neither an action nor proofs`);
    }

    if (!ctx.anchors.has(step.anchor))
      errors.push(
        `${where}: anchor "${step.anchor}" must be one of ${[...ctx.anchors].join(', ')}`
      );
    const look = step.looksGood;
    if (look) {
      if (look.sectionIds) {
        if (look.manifest !== PEN_MANIFEST_PATH)
          errors.push(
            `${where}: looksGood.manifest must be ${PEN_MANIFEST_PATH}`
          );
        for (const id of look.sectionIds) {
          if (!ctx.frames.has(id))
            errors.push(
              `${where}: section ${id} is not in ${PEN_MANIFEST_PATH}`
            );
          else if (!id.startsWith(`${step.anchor}/`))
            errors.push(
              `${where}: section ${id} is not under anchor ${step.anchor}`
            );
        }
      } else if (look.penNodeId !== 'pending-no-design') {
        errors.push(
          `${where}: looksGood needs sectionIds, or penNodeId "pending-no-design"`
        );
      }
    }

    const conv = step.conversion;
    if (conv) {
      if (!CONVERSION_KINDS.includes(conv.kind))
        errors.push(
          `${where}: conversion kind "${conv.kind}" must be one of ${CONVERSION_KINDS.join(', ')}`
        );
      else if (conv.kind === 'funnel-step' && !ctx.funnelSteps.has(conv.name))
        errors.push(
          `${where}: funnel step ${conv.name} is not in SIGNUP_FUNNEL_STEPS`
        );
      else if (conv.kind === 'server-event' && !ctx.serverEvents.has(conv.name))
        errors.push(
          `${where}: server event ${conv.name} is not in the server analytics inventory`
        );
      else if (
        conv.kind === 'client-event' &&
        !hasClientEvent(conv.name, ctx.clientSources)
      )
        errors.push(
          `${where}: client event ${conv.name} is never sent by track() in apps/web`
        );
      else if (conv.kind === 'route' && ctx.readFile(conv.name) === null)
        errors.push(`${where}: route file ${conv.name} does not exist`);
    }
  }
  return errors;
}

/**
 * The ratchet against the committed baseline: gaps must match exactly, so a
 * new gap fails and a closed gap forces its baseline entry out.
 */
export function checkBaseline(gaps, baseline) {
  const errors = [];
  if (!baseline) return [`${BASELINE_PATH} is missing`];
  if (baseline.schema !== BASELINE_SCHEMA)
    errors.push(`baseline schema must be ${BASELINE_SCHEMA}`);
  for (const marker of MARKERS) {
    const allowed = new Set(baseline.gaps?.[marker] ?? []);
    const actual = new Set(gaps[marker]);
    for (const id of actual) {
      if (!allowed.has(id))
        errors.push(
          `step ${id} has a new ${marker} gap: build the marker, it cannot be added to the baseline`
        );
    }
    for (const id of allowed) {
      if (!actual.has(id))
        errors.push(
          `step ${id} now has ${marker}: remove it from ${BASELINE_PATH} so the ratchet tightens`
        );
    }
  }
  return errors;
}

/** Against the merge base: the baseline never grows, new steps ship complete. */
export function compareWithBase(baseMap, baseBaseline, headMap, headBaseline) {
  if (!baseMap || !baseBaseline) return [];
  const errors = [];
  for (const marker of MARKERS) {
    const before = new Set(baseBaseline.gaps?.[marker] ?? []);
    for (const id of headBaseline.gaps?.[marker] ?? []) {
      if (!before.has(id))
        errors.push(
          `baseline grew: ${id} added to ${marker} gaps, it can only shrink`
        );
    }
  }
  const baseIds = new Set(baseMap.steps.map(s => s.id));
  for (const step of headMap.steps) {
    if (baseIds.has(step.id)) continue;
    for (const marker of MARKERS) {
      if ((headBaseline.gaps?.[marker] ?? []).includes(step.id))
        errors.push(
          `new step ${step.id} is in the ${marker} gaps: new steps ship with works, looksGood and conversion`
        );
    }
  }
  return errors;
}

/** Table rows: one per step, one cell per marker. */
export function buildTable(map, ctx) {
  return map.steps.map(step => ({
    id: step.id,
    name: step.name,
    paidOnly: step.paidOnly,
    works: markerState(step, 'works', ctx),
    looksGood: markerState(step, 'looksGood', ctx),
    conversion: markerState(step, 'conversion', ctx),
  }));
}

export function summarize(rows) {
  const total = rows.length;
  const count = marker => rows.filter(row => row[marker].ok).length;
  return {
    steps: total,
    works: count('works'),
    looksGood: count('looksGood'),
    conversion: count('conversion'),
  };
}

const mark = cell => (cell.ok ? 'yes' : `NO (${cell.reason})`);

export function renderText(rows) {
  const width = Math.max(...rows.map(r => r.id.length), 4);
  const lines = rows.map(
    r =>
      `${r.id.padEnd(width)}  works ${r.works.ok ? 'yes' : 'NO '}  looks ${
        r.looksGood.ok ? 'yes' : 'NO '
      }  conv ${r.conversion.ok ? 'yes' : 'NO '}${r.paidOnly ? '  (paid)' : ''}`
  );
  const s = summarize(rows);
  lines.push(
    `golden-path-funnel: ${s.steps} steps; works ${s.works}/${s.steps}, looks good ${s.looksGood}/${s.steps}, conversion ${s.conversion}/${s.steps}`
  );
  return lines.join('\n');
}

export function renderMarkdown(rows) {
  const out = [
    '| # | Step | Works | Looks good | Conversion |',
    '| - | - | - | - | - |',
  ];
  rows.forEach((r, i) => {
    out.push(
      `| ${i + 1} | ${r.name} | ${mark(r.works)} | ${mark(r.looksGood)} | ${mark(r.conversion)} |`
    );
  });
  const s = summarize(rows);
  out.push(
    `| | **${s.steps} steps** | **${s.works}/${s.steps}** | **${s.looksGood}/${s.steps}** | **${s.conversion}/${s.steps}** |`
  );
  return out.join('\n');
}

function git(args) {
  try {
    return execFileSync('git', args, {
      cwd: ROOT,
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'ignore'],
      maxBuffer: 64 * 1024 * 1024,
    }).trim();
  } catch {
    return null;
  }
}

function resolveBase(explicit) {
  const ref =
    explicit ??
    process.env.GOLDEN_PATH_FUNNEL_BASE ??
    `origin/${process.env.GITHUB_BASE_REF || 'main'}`;
  return (
    git(['merge-base', ref, 'HEAD']) ??
    git(['rev-parse', '--verify', '--quiet', `${ref}^{commit}`])
  );
}

function readAtBase(sha, file) {
  if (!sha) return null;
  const text = git(['show', `${sha}:${file}`]);
  return text ? JSON.parse(text) : null;
}

function readRepoFile(file) {
  const full = path.join(ROOT, file);
  return existsSync(full) ? readFileSync(full, 'utf8') : null;
}

function walk(dir, accept, out = []) {
  const full = path.join(ROOT, dir);
  if (!existsSync(full)) return out;
  for (const name of readdirSync(full)) {
    if (name === 'node_modules' || name === '.next' || name.startsWith('.'))
      continue;
    const rel = path.join(dir, name);
    if (statSync(path.join(ROOT, rel)).isDirectory()) walk(rel, accept, out);
    else if (accept(name)) out.push(rel);
  }
  return out;
}

const isAppSource = name =>
  /\.(?:ts|tsx)$/u.test(name) && !/\.(?:test|spec|stories)\./u.test(name);

function loadContext() {
  const outcome = JSON.parse(readRepoFile(OUTCOME_PATH) ?? '{"actions":[]}');
  const manifest = JSON.parse(
    readRepoFile(PEN_MANIFEST_PATH) ?? '{"frames":[]}'
  );
  const scope = JSON.parse(readRepoFile(STEP_SCOPE_PATH) ?? '{"steps":{}}');
  const clientDirs = ['components', 'app', 'lib', 'hooks', 'features'];
  const clientFiles = clientDirs.flatMap(dir =>
    walk(path.join('apps/web', dir), isAppSource)
  );
  return {
    outcomeActions: new Map(outcome.actions.map(a => [a.id, a])),
    frames: new Map(
      (manifest.frames ?? []).map(frame => [frame.sectionId, frame])
    ),
    anchors: new Set(Object.keys(scope.steps ?? {})),
    funnelSteps: new Set(
      parseFunnelSteps(readRepoFile(SIGNUP_FUNNEL_PATH) ?? '')
    ),
    serverEvents: parseServerEvents(readRepoFile(ALLOWLIST_PATH) ?? ''),
    clientSources: clientFiles.map(file => readRepoFile(file) ?? ''),
    readFile: readRepoFile,
  };
}

export function main(argv = process.argv.slice(2)) {
  const map = JSON.parse(readRepoFile(MAP_PATH) ?? 'null');
  if (!map) {
    console.error(`golden-path-funnel: ${MAP_PATH} is missing`);
    return 1;
  }
  const baseline = JSON.parse(readRepoFile(BASELINE_PATH) ?? 'null');
  const baseIndex = argv.indexOf('--base');
  const baseSha = resolveBase(baseIndex >= 0 ? argv[baseIndex + 1] : undefined);
  const ctx = loadContext();
  const rows = buildTable(map, ctx);
  const gaps = computeGaps(map, ctx);
  const errors = [
    ...validateMap(map, ctx),
    ...checkBaseline(gaps, baseline),
    ...(baseline
      ? compareWithBase(
          readAtBase(baseSha, MAP_PATH),
          readAtBase(baseSha, BASELINE_PATH),
          map,
          baseline
        )
      : []),
  ];
  const strict = argv.includes('--strict');
  if (strict) {
    for (const marker of MARKERS) {
      for (const id of gaps[marker])
        errors.push(`strict: step ${id} lacks ${marker}`);
    }
  }
  if (argv.includes('--json')) {
    console.log(
      JSON.stringify({ summary: summarize(rows), rows, gaps, errors }, null, 2)
    );
  } else if (argv.includes('--markdown')) {
    console.log(renderMarkdown(rows));
  } else {
    console.log(renderText(rows));
    for (const error of errors) console.error(`error: ${error}`);
  }
  return errors.length ? 1 : 0;
}

if (
  process.argv[1] &&
  path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)
) {
  process.exitCode = main();
}
