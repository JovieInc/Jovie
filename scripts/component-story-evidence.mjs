#!/usr/bin/env node
/**
 * Story-capture producer for the component certificate's `visual` and `a11y`
 * criteria. Captures the stories of every certified component (packages/ui
 * and apps/web) from a running Storybook in light and dark and writes
 * `jovie.component-story-evidence/v1` receipts bound to each component's own
 * render closure (`jovie.component-render-inputs/v2`), so a later run reuses
 * every receipt whose inputs did not change:
 *
 *   node scripts/component-story-evidence.mjs --base-url http://localhost:6006 \
 *     --out-dir /tmp/story-evidence [--index index.json] [--reuse-dir prior] \
 *     [--shard 1/2] [--component packages/ui/atoms/button.tsx] [--local]
 *   node scripts/component-story-evidence.mjs --index index.json --reuse-dir prior --plan 64
 *       (no browser: prints {shards, matrix, capture, reused, renders} as JSON)
 *   node scripts/component-story-evidence.mjs --list        (selection only, no browser)
 *   node scripts/component-story-evidence.mjs --merge --reuse-dir prior \
 *     --out-dir all [--expect N] shard-1 shard-2
 *
 * Per story × theme it fails on: no render, a Storybook render/play error,
 * any page error or console error, the preview not applying the theme, or any
 * WCAG 2.2 AA axe violation (a11y). It records a sha256 of a viewport
 * screenshot (visual); there are no pixel baselines yet, so nothing is
 * compared. Storybook never runs on gem: see runnerRefusal().
 */
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { parseArgs } from 'node:util';
import {
  COVERAGE_ROOTS,
  listComponentsInRoot,
  REPO_ROOT,
} from './component-ship-policy.mjs';
import { componentRenderBindings } from './lib/component-render-closure.mjs';
import { storybookProfile } from './lib/component-render-inputs.mjs';
import { openStoryBrowser } from './lib/component-story-browser.mjs';
import {
  budgetedShard,
  budgetStoryShards,
  captureStoryJobs,
  completedStoryWork,
  MAX_CONCURRENT_SHARDS,
  mergeStoryCosts,
  STORY_TARGET_MS,
  STORY_WORKERS,
  storyCostKey,
} from './lib/component-story-budget.mjs';
import {
  prepareStoryReuse,
  readStoryCheckpointJson,
} from './lib/component-story-checkpoint.mjs';
import {
  assembleEvidence,
  mergeEvidence,
  parseShard,
  reusableReceipts,
  runnerRefusal,
  STORY_THEMES,
  selectStories,
  shardComponents,
  shardCount,
  summarizeEvidence,
} from './lib/component-story-evidence-lib.mjs';

const { values, positionals } = parseArgs({
  allowPositionals: true,
  options: {
    'base-url': { type: 'string', default: 'http://localhost:6006' },
    'out-dir': { type: 'string', default: 'component-story-evidence' },
    'repo-root': { type: 'string', default: REPO_ROOT },
    'storybook-cwd': { type: 'string', default: 'apps/web' },
    component: { type: 'string', multiple: true },
    shard: { type: 'string' },
    concurrency: { type: 'string', default: String(STORY_WORKERS) },
    'timeout-ms': { type: 'string', default: '45000' },
    'deadline-ms': { type: 'string' },
    local: { type: 'boolean', default: false },
    list: { type: 'boolean', default: false },
    merge: { type: 'boolean', default: false },
    index: { type: 'string' },
    'reuse-dir': { type: 'string' },
    'retry-dir': { type: 'string' },
    'prepare-reuse-dir': { type: 'string' },
    'shard-plan': { type: 'string' },
    plan: { type: 'string' },
    expect: { type: 'string' },
  },
});

const root = resolve(values['repo-root']);
const outDir = resolve(values['out-dir']);
const log = message => console.error(`[story-evidence] ${message}`);
const writeJson = (path, data) =>
  writeFileSync(path, `${JSON.stringify(data, null, 1)}\n`);

function writeEvidence(evidence) {
  mkdirSync(outDir, { recursive: true });
  writeJson(join(outDir, 'visual.json'), evidence.visual);
  writeJson(join(outDir, 'a11y.json'), evidence.a11y);
  const lines = summarizeEvidence(evidence);
  for (const line of lines) console.log(line);
  const failed = Object.keys(evidence.visual.components).filter(
    path =>
      evidence.visual.components[path].status === 'fail' ||
      evidence.a11y.components[path]?.status === 'fail'
  ).length;
  console.log(
    `components ${lines.length}, failing ${failed}; wrote ${join(outDir, 'visual.json')} and a11y.json`
  );
}

const readJsonIn = (dir, name) => {
  const path = join(resolve(dir), name);
  return existsSync(path) ? JSON.parse(readFileSync(path, 'utf8')) : null;
};
const prior = values['reuse-dir']
  ? {
      visual: readJsonIn(values['reuse-dir'], 'visual.json')?.components ?? {},
      a11y: readJsonIn(values['reuse-dir'], 'a11y.json')?.components ?? {},
    }
  : { visual: {}, a11y: {} };

const componentPaths = new Set();
for (const coverageRoot of COVERAGE_ROOTS)
  for (const c of listComponentsInRoot(coverageRoot, root))
    componentPaths.add(c.sourceRel);

/** Current source hash and v2 closure binding for each component path. */
function currentInputs(paths) {
  const { bindings, problem, stats } = componentRenderBindings(
    root,
    componentPaths,
    storybookProfile(process.env)
  );
  if (problem) throw new Error(`render inputs unavailable: ${problem}`);
  if (stats.global)
    log(`${stats.global} components fall back to the global digest`);
  const inputs = new Map();
  for (const path of paths)
    inputs.set(path, {
      renderInputs: bindings.get(path),
      sourceHash: createHash('sha256')
        .update(readFileSync(join(root, path)))
        .digest('hex'),
    });
  return inputs;
}

if (values.merge) {
  if (!positionals.length && !values['reuse-dir'])
    throw new Error('--merge needs shard directories or --reuse-dir');
  const shards = positionals.map(dir => ({
    visual: readJsonIn(dir, 'visual.json'),
    a11y: readJsonIn(dir, 'a11y.json'),
  }));
  const missing = positionals.filter(
    (_, i) => !shards[i].visual || !shards[i].a11y
  );
  if (missing.length)
    throw new Error(`shard evidence missing in ${missing.join(', ')}`);
  const visual = mergeEvidence(shards.map(s => s.visual));
  const a11y = mergeEvidence(shards.map(s => s.a11y));
  const captured = Object.keys(visual.components).length;
  if (values.expect !== undefined && captured !== Number(values.expect))
    throw new Error(
      `shards captured ${captured} components, plan expected ${values.expect}`
    );
  // Carry forward every prior receipt the current tree still matches.
  const carried = [...componentPaths].filter(
    path => !visual.components[path] && prior.visual[path]
  );
  const reuse = reusableReceipts(prior, currentInputs(carried));
  for (const [path, receipts] of reuse) {
    visual.components[path] = receipts.visual;
    a11y.components[path] = receipts.a11y;
  }
  const sorted = file => ({
    components: Object.fromEntries(
      Object.entries(file.components).sort(([a], [b]) => a.localeCompare(b))
    ),
  });
  log(`merged ${captured} captured and ${reuse.size} reused components`);
  writeEvidence({ visual: sorted(visual), a11y: sorted(a11y) });
  const timingDirs = [values['reuse-dir'], ...positionals].filter(Boolean);
  writeJson(
    join(outDir, 'timings.json'),
    mergeStoryCosts(
      ...timingDirs.map(dir => readStoryCheckpointJson(dir, 'timings.json'))
    )
  );
  process.exit(0);
}

const refusal =
  values.list || values.plan
    ? null
    : runnerRefusal(process.env, { local: values.local });
if (refusal) {
  log(refusal);
  process.exit(2);
}

const baseUrl = values['base-url'].replace(/\/+$/, '');
let index;
if (values.index)
  index = JSON.parse(readFileSync(resolve(values.index), 'utf8'));
else {
  const indexResponse = await fetch(`${baseUrl}/index.json`);
  if (!indexResponse.ok)
    throw new Error(
      `${baseUrl}/index.json answered HTTP ${indexResponse.status}`
    );
  index = await indexResponse.json();
}

const selection = selectStories(index, componentPaths, values['storybook-cwd']);
if (selection.unmapped.length)
  log(
    `${selection.unmapped.length} story files cover no certified component (e.g. ${selection.unmapped[0]}); not evidence`
  );
let selected = selection.components;
if (values.component?.length) {
  const wanted = new Set(values.component);
  selected = new Map([...selected].filter(([path]) => wanted.has(path)));
  for (const path of wanted)
    if (!selected.has(path))
      log(`${path} has no stories in the Storybook index`);
}

const inputs = currentInputs(selected.keys());
if (values.plan && values['prepare-reuse-dir']) {
  const checkpoint = values['retry-dir']
    ? readStoryCheckpointJson(values['retry-dir'], 'receipts.json')
    : null;
  const recovered = prepareStoryReuse(
    prior,
    checkpoint,
    inputs,
    selected,
    values['prepare-reuse-dir']
  );
  log(`${recovered} exact component pairs recovered from the retry checkpoint`);
}
const reuse = reusableReceipts(prior, inputs);
const pending = new Map([...selected].filter(([path]) => !reuse.has(path)));
const renders = [...pending.values()].reduce(
  (sum, ids) => sum + ids.length * STORY_THEMES.length,
  0
);
log(
  `${selected.size} components with stories: ${reuse.size} reused, ${pending.size} to capture (${renders} renders)`
);
if (values.plan) {
  const max = Number(values.plan) || 1;
  let shards = shardCount(renders, max);
  if (values['shard-plan']) {
    const costs = mergeStoryCosts(
      ...[values['reuse-dir'], values['retry-dir']]
        .filter(Boolean)
        .map(dir => readStoryCheckpointJson(dir, 'timings.json'))
    );
    const current = Object.fromEntries(
      [...selected.values()].flatMap(ids =>
        ids
          .flatMap(id => STORY_THEMES.map(theme => storyCostKey(id, theme)))
          .filter(key => key in costs)
          .map(key => [key, costs[key]])
      )
    );
    const allocation = budgetStoryShards(pending, current, max);
    shards = allocation.length;
    writeJson(values['shard-plan'], allocation);
    if (values['prepare-reuse-dir'])
      writeJson(join(values['prepare-reuse-dir'], 'timings.json'), current);
    const estimates = allocation
      .map(shard => shard.estimateMs)
      .sort((a, b) => a - b);
    log(
      `projected shard p95 ${Math.ceil((estimates[Math.ceil(shards * 0.95) - 1] ?? 0) / 1000)}s; ${Object.keys(current).length} measured story/theme costs`
    );
    // A shard that cannot finish inside the capture deadline is rejected and
    // its work is discarded, so a saturated plan silently buys nothing and
    // repeats on every push. Say so instead of planning doomed shards.
    const over = allocation.filter(
      shard => shard.estimateMs > STORY_TARGET_MS
    ).length;
    if (over)
      log(
        `::warning::story shard plan is saturated: ${over}/${shards} shards exceed the ${STORY_TARGET_MS / 60_000} minute target at a ${max} shard cap, so most work will be rejected at the capture deadline. Raise MAX_SHARDS or shrink RENDERS_PER_SHARD.`
      );
  }
  // Shards beyond the matrix concurrency run in later waves, so a cold run
  // takes a multiple of the per-shard target. Report it so the budget check
  // measures the run it will actually get, not one wave of it.
  const waves = Math.max(1, Math.ceil(shards / MAX_CONCURRENT_SHARDS));
  console.log(
    JSON.stringify({
      shards,
      matrix: Array.from({ length: shards }, (_, i) => i + 1),
      capture: pending.size,
      reused: reuse.size,
      renders,
      waves,
      budget: Math.ceil((waves * STORY_TARGET_MS) / 60_000),
    })
  );
  process.exit(0);
}

const sharded = values.shard !== undefined;
const shard = parseShard(values.shard);
const owned = values['shard-plan']
  ? budgetedShard(
      pending,
      shard,
      JSON.parse(readFileSync(values['shard-plan'], 'utf8'))
    )
  : shardComponents(pending, shard);
if (values.list) {
  for (const [path, ids] of owned) console.log(`${path}\t${ids.join(' ')}`);
  process.exit(0);
}

const components = new Map(
  [...owned].map(([path, storyIds]) => [
    path,
    { storyIds, ...inputs.get(path) },
  ])
);
const jobs = [];
for (const [path, { storyIds }] of components)
  for (const storyId of storyIds)
    for (const theme of STORY_THEMES) jobs.push({ path, storyId, theme });
log(
  `capturing ${jobs.length} story × theme renders for ${components.size} components`
);
/** Unsharded runs write a complete set: reused receipts plus new captures. */
function withReuse(evidence) {
  if (sharded) return evidence;
  for (const [path, receipts] of reuse) {
    evidence.visual.components[path] = receipts.visual;
    evidence.a11y.components[path] = receipts.a11y;
  }
  return evidence;
}
// No jobs: a shard with nothing to do writes an empty, mergeable result.
if (!jobs.length) {
  if (!selection.components.size) process.exit(1);
  writeEvidence(
    withReuse({ visual: { components: {} }, a11y: { components: {} } })
  );
  process.exit(0);
}

const deadline = values['deadline-ms'] ? Number(values['deadline-ms']) : null;
if (deadline !== null && !Number.isSafeInteger(deadline))
  throw new Error('invalid story capture deadline');
const signal =
  deadline === null
    ? undefined
    : deadline <= Date.now()
      ? AbortSignal.abort()
      : AbortSignal.timeout(deadline - Date.now());
const browser = await openStoryBrowser(root, {
  baseUrl,
  timeoutMs: Number(values['timeout-ms']),
  log,
});
const abort = () => browser.close().catch(() => {});
if (signal?.aborted) abort();
else signal?.addEventListener('abort', abort, { once: true });
let captures;
try {
  await browser.warmUp().catch(error => {
    if (!signal?.aborted) throw error;
  });
  captures = await captureStoryJobs(jobs, {
    workers: Math.max(1, Number(values.concurrency) || STORY_WORKERS),
    signal,
    capture: async job => {
      const result = await browser.capture(job);
      if (result.errors.length || result.violations.length || !result.rendered)
        log(
          `${job.storyId} [${job.theme}] ${result.rendered ? 'rendered' : 'did not render'}` +
            ` errors=${result.errors.length} axe=${result.violations.map(v => v.id).join(',') || 0}`
        );
      return result;
    },
  });
} finally {
  signal?.removeEventListener('abort', abort);
  await browser.close();
}
const { complete, results, timings } = completedStoryWork(components, captures);
if (!results.some(c => c.rendered) && !signal?.aborted) {
  log('no story rendered; Storybook or the browser is broken, writing nothing');
  process.exit(1);
}
writeEvidence(withReuse(assembleEvidence(complete, results)));
writeJson(join(outDir, 'timings.json'), timings);
if (complete.size !== components.size) {
  log(
    `deadline: ${complete.size}/${components.size} complete components; retry evidence only`
  );
  process.exitCode = 75;
}
