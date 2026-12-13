// api-budget: github-actions-token 105/hr - daily report, five workflow windows and at most 100 staging job lists
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { runGh } from '../../packages/api-client/gh.ts';

const file = 'docs/metrics/golden-path-gates.json';
const workflows = [
  'golden-path',
  'synthetic-monitoring',
  'm2-revenue-path-canary',
  'golden-path-nightly',
] as const;
const jobs = {
  stagingHealth: 'Canary Health Gate (staging) / Canary health gate',
  stagingWalk: 'Golden Path staging gate',
};
const windows = {
  'golden-path': 20,
  'synthetic-monitoring': 20,
  'm2-revenue-path-canary': 20,
  'golden-path-nightly': 20,
  stagingHealth: 16,
  stagingWalk: 16,
};
type Metric = keyof typeof windows;
type Floors = Record<Metric, number>;
type Run = { id: number; conclusion: string };
type Job = { name: string; conclusion: string | null };
type History = {
  runs: (workflow: string, limit: number) => Promise<Run[]> | Run[];
  jobs: (id: number) => Promise<Job[]> | Job[];
};
const metrics = Object.keys(windows) as Metric[];

export function validate(floors: Floors, previous?: Floors) {
  for (const key of metrics) {
    const floor = floors[key];
    if (
      !Number.isInteger(floor) ||
      floor < (previous?.[key] ?? 0) ||
      floor > windows[key]
    ) {
      throw new Error(
        `Invalid or lowered ${key} floor: ${floor}/${windows[key]}`
      );
    }
  }
}

export async function measure(history: History) {
  const samples = Object.fromEntries(
    metrics.map(key => [key, new Array<string>()])
  ) as Record<Metric, string[]>;
  for (const key of workflows) {
    samples[key] = (await history.runs(key, windows[key])).map(
      run => run.conclusion
    );
  }
  for (const run of await history.runs('staging-controller', 100)) {
    const records = await history.jobs(run.id);
    for (const key of Object.keys(jobs) as (keyof typeof jobs)[]) {
      const job = records.find(
        row => row.name === `staging-release / ${jobs[key]}`
      );
      if (
        job?.conclusion &&
        job.conclusion !== 'skipped' &&
        samples[key].length < windows[key]
      ) {
        samples[key].push(job.conclusion);
      }
    }
    if (
      samples.stagingHealth.length === windows.stagingHealth &&
      samples.stagingWalk.length === windows.stagingWalk
    )
      break;
  }
  return samples;
}

export function evaluate(
  samples: Awaited<ReturnType<typeof measure>>,
  floors: Floors
) {
  validate(floors);
  return metrics.map(key => {
    const count = samples[key].length;
    const green = samples[key].filter(result => result === 'success').length;
    const status =
      count !== windows[key]
        ? 'incomplete'
        : green < floors[key]
          ? 'regression'
          : 'pass';
    return {
      key,
      green,
      count,
      floor: floors[key],
      window: windows[key],
      status,
    };
  });
}

async function api(path: string, filter: string) {
  const result = await runGh(
    ['api', `repos/{owner}/{repo}/actions/${path}`, '--jq', filter],
    { priority: 'report', maxAttempts: 1 }
  );
  if (result.code !== 0) {
    process.exitCode = result.code;
    throw new Error(
      `GitHub Actions history unavailable for ${path} (exit ${result.code})`
    );
  }
  return JSON.parse(result.stdout);
}

if (import.meta.main) {
  const floors = JSON.parse(readFileSync(file, 'utf8'));
  if (process.argv[2] === '--guard') {
    const git = (...args: string[]) =>
      execFileSync('git', args, { encoding: 'utf8' }).trim();
    const base = git('rev-parse', '--verify', 'HEAD^1^{commit}');
    const previous = git('ls-tree', '--name-only', base, '--', file)
      ? JSON.parse(git('show', `${base}:${file}`))
      : undefined;
    validate(floors, previous);
  } else {
    const samples = await measure({
      runs: (name, limit) =>
        api(
          `workflows/${name}.yml/runs?status=completed&per_page=${limit}`,
          '[.workflow_runs[] | {id, conclusion}]'
        ),
      jobs: id =>
        api(`runs/${id}/jobs?per_page=100`, '[.jobs[] | {name, conclusion}]'),
    });
    const rows = evaluate(samples, floors);
    console.log(JSON.stringify(rows));
    if (rows.some(row => row.status !== 'pass')) process.exitCode = 1;
  }
}
