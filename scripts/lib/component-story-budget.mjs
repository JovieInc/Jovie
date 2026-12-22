import { STORY_THEMES } from './component-story-evidence-lib.mjs';

export const STORY_WORKERS = 4;
const SETUP_MS = 120_000;
/**
 * Per-shard capture target, including shard setup. It sits well below the
 * capture job's 23 minute deadline so a planned shard finishes and uploads,
 * and it is the value the planner minimizes against.
 */
export const STORY_TARGET_MS = 18 * 60_000;
/**
 * Shards the capture matrix may hold open at once. The workflow's
 * `max-parallel` must equal this: extra shards run in later waves, so peak
 * concurrency and peak runner demand stay at the fixed 20 shard matrix the
 * lane used before the cap was raised. A test pins the two together.
 */
export const MAX_CONCURRENT_SHARDS = 20;
const DEFAULT_RENDER_MS = 6520;

export function storyCostKey(storyId, theme) {
  return `${storyId}:${theme}`;
}

export function mergeStoryCosts(...sources) {
  const costs = Object.create(null);
  for (const source of sources)
    for (const [key, ms] of Object.entries(source ?? {}))
      if (
        /:(?:light|dark)$/.test(key) &&
        Number.isInteger(ms) &&
        ms > 0 &&
        ms <= 120_000
      )
        costs[key] = ms;
  return costs;
}

export function budgetStoryShards(components, costs, maxShards) {
  const ranked = [...components]
    .map(([path, ids]) => {
      const samples = ids.flatMap(id =>
        STORY_THEMES.map(
          theme => costs[storyCostKey(id, theme)] ?? DEFAULT_RENDER_MS
        )
      );
      return {
        path,
        work: samples.reduce((sum, ms) => sum + ms, 0),
        longest: Math.max(...samples),
      };
    })
    .sort((a, b) => b.work - a.work || a.path.localeCompare(b.path));
  let result = [];
  for (let size = 1; size <= Math.min(maxShards, ranked.length); size++) {
    const shards = Array.from({ length: size }, () => ({
      paths: [],
      work: 0,
      longest: 0,
      estimateMs: SETUP_MS,
    }));
    for (const component of ranked) {
      const shard = shards.reduce((least, next) =>
        next.work < least.work ? next : least
      );
      shard.paths.push(component.path);
      shard.work += component.work;
      shard.longest = Math.max(shard.longest, component.longest);
      shard.estimateMs =
        SETUP_MS +
        Math.ceil(
          (shard.work + (STORY_WORKERS - 1) * shard.longest) / STORY_WORKERS
        );
    }
    result = shards;
    if (shards.every(shard => shard.estimateMs <= STORY_TARGET_MS)) break;
  }
  return result.map(({ paths, estimateMs }) => ({ paths, estimateMs }));
}

export function budgetedShard(components, { index, total }, allocation) {
  if (
    !Array.isArray(allocation) ||
    allocation.length !== total ||
    allocation.some(shard => !Array.isArray(shard?.paths))
  )
    throw new Error('invalid story shard plan');
  const paths = allocation.flatMap(shard => shard.paths);
  if (
    paths.length !== components.size ||
    new Set(paths).size !== components.size ||
    paths.some(path => !components.has(path))
  )
    throw new Error(
      'story shard plan does not cover exactly the pending components'
    );
  return new Map(
    allocation[index - 1].paths.map(path => [path, components.get(path)])
  );
}

export async function captureStoryJobs(jobs, { workers, signal, capture }) {
  const captured = [];
  let next = 0;
  await Promise.all(
    Array.from({ length: workers }, async () => {
      while (!signal?.aborted && next < jobs.length) {
        const job = jobs[next++];
        const start = performance.now();
        try {
          const result = await capture(job);
          if (!signal?.aborted)
            captured.push({
              job,
              result,
              ms: Math.round(performance.now() - start),
            });
        } catch (error) {
          if (!signal?.aborted) throw error;
        }
      }
    })
  );
  return captured;
}

export function completedStoryWork(components, captures) {
  const counts = new Map();
  const timings = Object.create(null);
  for (const { job, result, ms } of captures) {
    counts.set(job.path, (counts.get(job.path) ?? 0) + 1);
    if (result.screenshotSha256)
      timings[storyCostKey(job.storyId, job.theme)] = Math.max(1, ms);
  }
  const complete = new Map(
    [...components].filter(
      ([path, { storyIds }]) =>
        counts.get(path) === storyIds.length * STORY_THEMES.length
    )
  );
  return { complete, results: captures.map(({ result }) => result), timings };
}
