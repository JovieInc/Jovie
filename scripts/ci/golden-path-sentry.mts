// api-budget: sentry-api 4/hr - one paged read of unresolved production issues (at most 3 pages) per manual or scheduled run
import { readFileSync } from 'node:fs';
import { ApiError, createApiClient } from '../../packages/api-client/client.ts';
import { hashCredential } from '../../packages/api-client/store.ts';
import {
  loadRoutes,
  previousVersion,
  type RouteMap,
  transactions,
} from './golden-path-routes.mts';

export const BASELINE_FILE = 'docs/metrics/golden-path-sentry.json';
export const WINDOW = {
  project: 'jovie-web',
  environments: ['vercel-production', 'production'],
  query: 'is:unresolved',
  statsPeriod: '90d',
};
const MAX_PAGES = 3;

export type Issue = { shortId: string; culprit: string | null };
export type Reading = {
  total: number;
  steps: Record<string, { open: number; issues: string[] }>;
};
export type Baseline = Reading & Record<string, unknown>;

export function attribute(issues: Issue[], map: RouteMap): Reading {
  const all = new Set<string>();
  const steps: Reading['steps'] = {};
  for (const [step, routes] of Object.entries(map.steps)) {
    const names = transactions(routes);
    const hits = issues
      .filter(issue => issue.culprit && names.has(issue.culprit.trim()))
      .map(issue => issue.shortId)
      .sort();
    for (const id of hits) all.add(id);
    steps[step] = { open: hits.length, issues: hits };
  }
  return { total: all.size, steps };
}

export function validate(next: Reading, previous?: Reading) {
  const counts = (reading: Reading) => ({
    total: reading.total,
    ...Object.fromEntries(
      Object.entries(reading.steps ?? {}).map(([step, row]) => [step, row.open])
    ),
  });
  const now = counts(next);
  const before = previous ? counts(previous) : {};
  for (const key of Object.keys(before)) {
    if (!(key in now)) throw new Error(`Sentry baseline dropped ${key}`);
  }
  for (const [key, value] of Object.entries(now)) {
    const ceiling = (before as Record<string, number>)[key];
    if (
      !Number.isInteger(value) ||
      value < 0 ||
      (ceiling !== undefined && value > ceiling)
    ) {
      throw new Error(`Invalid or raised Sentry baseline for ${key}: ${value}`);
    }
  }
}

export function evaluate(reading: Reading, baseline: Reading) {
  validate(baseline);
  const rows = Object.entries(baseline.steps).map(([step, base]) => {
    const now = reading.steps[step];
    const known = new Set(base.issues);
    return {
      key: step,
      open: now?.open ?? null,
      baseline: base.open,
      newIssues: (now?.issues ?? []).filter(id => !known.has(id)),
      status: !now
        ? 'incomplete'
        : now.open > base.open
          ? 'regression'
          : 'pass',
    };
  });
  rows.push({
    key: 'total',
    open: reading.total,
    baseline: baseline.total,
    newIssues: [],
    status: reading.total > baseline.total ? 'regression' : 'pass',
  });
  return rows;
}

export async function measure(
  page: (
    cursor: string | null
  ) => Promise<{ issues: Issue[]; next: string | null }>
) {
  const issues: Issue[] = [];
  let cursor: string | null = null;
  for (let index = 0; index < MAX_PAGES; index++) {
    const result = await page(cursor);
    issues.push(...result.issues);
    cursor = result.next;
    if (!cursor) return issues;
  }
  throw new Error(
    `More than ${MAX_PAGES * 100} unresolved issues; widen MAX_PAGES deliberately`
  );
}

export function nextCursor(link: string | null) {
  const next = (link ?? '').split(',').find(part => /rel="next"/.test(part));
  if (!next || !/results="true"/.test(next)) return null;
  return /cursor="([^"]+)"/.exec(next)?.[1] ?? null;
}

function sentryPager(token: string, org: string) {
  const client = createApiClient({
    provider: 'sentry',
    credential: hashCredential('sentry', token),
    authorize: headers => headers.set('authorization', `Bearer ${token}`),
  });
  const { providers } = JSON.parse(
    readFileSync(
      new URL('../../packages/api-client/providers.json', import.meta.url),
      'utf8'
    )
  ) as { providers: Record<string, { hosts: string[]; pathPrefix: string }> };
  const api = `https://${providers.sentry.hosts[0]}${providers.sentry.pathPrefix}0`;
  const get = async (path: string) => {
    try {
      return await client.request({
        url: `${api}${path}`,
        priority: 'report',
        write: false,
        idempotent: true,
        timeoutMs: 20_000,
        maxAttempts: 2,
      });
    } catch (error) {
      const status = error instanceof ApiError ? error.status : 'transport';
      throw new Error(
        `Sentry read failed for ${path.split('?')[0]} (${status})`
      );
    }
  };
  let projectId: string | null = null;
  return async (cursor: string | null) => {
    projectId ??= (await get(`/projects/${org}/${WINDOW.project}/`)).json<{
      id: string;
    }>().id;
    const query = new URLSearchParams({
      project: projectId,
      query: WINDOW.query,
      statsPeriod: WINDOW.statsPeriod,
      sort: 'date',
      limit: '100',
      ...(cursor ? { cursor } : {}),
    });
    for (const environment of WINDOW.environments) {
      query.append('environment', environment);
    }
    const response = await get(`/organizations/${org}/issues/?${query}`);
    return {
      issues: response
        .json<Issue[]>()
        .map(({ shortId, culprit }) => ({ shortId, culprit })),
      next: nextCursor(response.headers.get('link')),
    };
  };
}

if (import.meta.main) {
  const mode = process.argv[2];
  const baseline = (): Baseline =>
    JSON.parse(readFileSync(BASELINE_FILE, 'utf8'));
  if (mode === '--guard') {
    validate(baseline(), previousVersion(BASELINE_FILE));
  } else {
    const token = process.env.SENTRY_AUTH_TOKEN;
    const org = process.env.SENTRY_ORG_SLUG ?? process.env.SENTRY_ORG;
    if (!token || !org) {
      console.error(
        'SENTRY_AUTH_TOKEN and SENTRY_ORG_SLUG are required (read-only)'
      );
      process.exit(2);
    }
    const reading = attribute(
      await measure(sentryPager(token, org)),
      loadRoutes()
    );
    if (mode === '--reading') {
      console.log(
        JSON.stringify(
          {
            source: `Sentry organization issues API, project ${WINDOW.project}`,
            query: WINDOW.query,
            environments: WINDOW.environments,
            environmentNote:
              'vercel-production is the production tag since JOV-16055 (Dec 18, 2026); production is the legacy tag before it and ages out of the window',
            window: `issues last seen in the trailing ${WINDOW.statsPeriod}`,
            attribution:
              'issue culprit equals a mapped transaction from docs/metrics/golden-path-routes.json (GET <page>, <page>, or <METHOD> <api>)',
            measuredAt: new Date().toISOString(),
            ...reading,
          },
          null,
          2
        )
      );
    } else {
      const rows = evaluate(reading, baseline());
      console.log(JSON.stringify(rows));
      if (rows.some(row => row.status !== 'pass')) process.exitCode = 1;
    }
  }
}
