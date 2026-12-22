// api-budget: sentry-api 44/hr - one paged read of unresolved production issues (1 project lookup, at most 3 pages, at most 20 issues x 2 event/trace lookups for culprits that are not routes) per manual or scheduled run
import { readFileSync } from 'node:fs';
import { ApiError, createApiClient } from '../../packages/api-client/client.ts';
import { hashCredential } from '../../packages/api-client/store.ts';
import {
  argValue,
  baseVersion,
  guardRoutes,
  loadRoutes,
  parseTransaction,
  ROUTES_FILE,
  type RouteMap,
  staticSegments,
  stepMatches,
  type Transaction,
} from './golden-path-routes.mts';

export const BASELINE_FILE = 'docs/metrics/golden-path-sentry.json';
export const SETUP = {
  project: 'jovie-web',
  environments: ['vercel-production', 'production'],
  query: 'is:unresolved',
  statsPeriod: '90d',
  attribution: 'route-pattern/v2',
};
const MAX_PAGES = 3;
const MAX_LOOKUPS = 20;

export type Setup = typeof SETUP;
/** An issue and every transaction it was seen on, by the source that named it. */
export type Issue = {
  shortId: string;
  culprit: string | null;
  fallback?: { source: 'transaction' | 'url' | 'trace'; values: string[] };
};
export type StepRow = { open: number; issues: string[] };
export type Reading = {
  setup: Setup;
  total: number;
  steps: Record<string, StepRow>;
};
export type Baseline = Reading & Record<string, unknown>;

/** The transactions an issue counts under: its culprit, else its event's transaction, URL or trace. */
export function issueTransactions(issue: Issue): Transaction[] {
  const culprit = parseTransaction(issue.culprit);
  if (culprit) return [culprit];
  const values = issue.fallback?.values ?? [];
  if (issue.fallback?.source === 'url') {
    const method =
      /\b(GET|POST|PUT|PATCH|DELETE)$/.exec(issue.culprit ?? '')?.[1] ?? null;
    return values
      .map(value => parseTransaction(value))
      .filter((value): value is Transaction => !!value)
      .map(value => ({ ...value, method }));
  }
  return values
    .map(value => parseTransaction(value))
    .filter((value): value is Transaction => !!value);
}

export const needsLookup = (issue: Issue) => !parseTransaction(issue.culprit);

export function attribute(
  issues: Issue[],
  map: RouteMap,
  setup: Setup = SETUP,
  statics = staticSegments()
): Reading {
  const all = new Set<string>();
  const steps: Reading['steps'] = {};
  for (const [step, routes] of Object.entries(map.steps)) {
    const hits = issues
      .filter(issue =>
        issueTransactions(issue).some(transaction =>
          stepMatches(routes, transaction, statics)
        )
      )
      .map(issue => issue.shortId)
      .sort();
    for (const id of hits) all.add(id);
    steps[step] = { open: hits.length, issues: hits };
  }
  return { setup, total: all.size, steps };
}

const union = (reading: Reading) =>
  new Set(Object.values(reading.steps ?? {}).flatMap(row => row.issues));

export function validate(next: Reading, previous?: Reading) {
  const setup = next.setup ?? ({} as Setup);
  if (
    !setup.project ||
    !Array.isArray(setup.environments) ||
    !setup.query ||
    !setup.statsPeriod ||
    !setup.attribution
  ) {
    throw new Error('Sentry baseline needs its full setup');
  }
  for (const [step, row] of Object.entries(next.steps ?? {})) {
    const ids = row?.issues ?? [];
    if (row?.open !== ids.length || new Set(ids).size !== ids.length) {
      throw new Error(
        `Sentry baseline ${step} count must equal its issue list`
      );
    }
  }
  if (next.total !== union(next).size) {
    throw new Error('Sentry baseline total must equal its unique issues');
  }
  if (!previous) return;
  if (JSON.stringify(previous.setup) !== JSON.stringify(next.setup)) {
    throw new Error('Sentry baseline setup cannot change');
  }
  for (const [step, before] of Object.entries(previous.steps)) {
    const now = next.steps[step];
    if (!now) throw new Error(`Sentry baseline dropped ${step}`);
    const added = now.issues.filter(id => !before.issues.includes(id));
    if (added.length) {
      throw new Error(
        `Sentry baseline added ${step} issues: ${added.join(', ')}`
      );
    }
  }
}

export function evaluate(reading: Reading, baseline: Reading) {
  validate(baseline);
  const setupOk =
    JSON.stringify(reading.setup) === JSON.stringify(baseline.setup);
  const rows = Object.entries(baseline.steps).map(([step, base]) => {
    const now = reading.steps[step];
    const known = new Set(base.issues);
    const newIssues = (now?.issues ?? []).filter(id => !known.has(id));
    return {
      key: step,
      open: now?.open ?? null,
      baseline: base.open,
      newIssues,
      status: !now
        ? 'incomplete'
        : newIssues.length || now.open > base.open
          ? 'regression'
          : 'pass',
    };
  });
  const known = union(baseline);
  const newTotal = [...union(reading)].filter(id => !known.has(id)).sort();
  rows.push({
    key: 'total',
    open: reading.total,
    baseline: baseline.total,
    newIssues: newTotal,
    status:
      newTotal.length || reading.total > baseline.total ? 'regression' : 'pass',
  });
  if (!setupOk) {
    rows.push({
      key: 'setup',
      open: null,
      baseline: null,
      newIssues: [],
      status: 'setup-mismatch',
    });
  }
  return rows;
}

export async function measure<T extends Issue>(
  page: (cursor: string | null) => Promise<{ issues: T[]; next: string | null }>
) {
  const issues: T[] = [];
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

function sentryReader(token: string, org: string) {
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
  const page = async (cursor: string | null) => {
    projectId ??= (await get(`/projects/${org}/${SETUP.project}/`)).json<{
      id: string;
    }>().id;
    const query = new URLSearchParams({
      project: projectId,
      query: SETUP.query,
      statsPeriod: SETUP.statsPeriod,
      sort: 'date',
      limit: '100',
      ...(cursor ? { cursor } : {}),
    });
    for (const environment of SETUP.environments) {
      query.append('environment', environment);
    }
    const response = await get(`/organizations/${org}/issues/?${query}`);
    return {
      issues: response
        .json<(Issue & { id: string })[]>()
        .map(({ id, shortId, culprit }) => ({ id, shortId, culprit })),
      next: nextCursor(response.headers.get('link')),
    };
  };
  const fallback = async (id: string): Promise<Issue['fallback']> => {
    const event = (
      await get(`/organizations/${org}/issues/${id}/events/latest/`)
    ).json<{
      tags?: { key: string; value: string }[];
      contexts?: { trace?: { trace_id?: string } };
    }>();
    const tag = (key: string) =>
      event.tags?.find(item => item.key === key)?.value ?? '';
    if (parseTransaction(tag('transaction'))) {
      return { source: 'transaction', values: [tag('transaction')] };
    }
    if (parseTransaction(tag('url')))
      return { source: 'url', values: [tag('url')] };
    const trace = event.contexts?.trace?.trace_id;
    if (!trace || !/^[a-f0-9]{32}$/.test(trace)) return undefined;
    const query = new URLSearchParams({
      dataset: 'errors',
      query: `trace:${trace}`,
      field: 'transaction',
      statsPeriod: SETUP.statsPeriod,
    });
    query.append('field', 'count()');
    const rows = (await get(`/organizations/${org}/events/?${query}`)).json<{
      data: { transaction: string }[];
    }>().data;
    const values = [...new Set(rows.map(row => row.transaction))].filter(
      value => parseTransaction(value)
    );
    return values.length ? { source: 'trace', values } : undefined;
  };
  return { page, fallback };
}

/** Fill in event, URL or trace transactions for issues whose culprit is not a route. */
export async function resolveFallbacks(
  issues: (Issue & { id?: string })[],
  fallback: (id: string) => Promise<Issue['fallback']>
) {
  const pending = issues.filter(needsLookup);
  if (pending.length > MAX_LOOKUPS) {
    throw new Error(
      `${pending.length} issues have no route culprit (max ${MAX_LOOKUPS}); widen MAX_LOOKUPS and the api-budget line deliberately`
    );
  }
  for (const issue of pending) {
    if (issue.id) issue.fallback = await fallback(issue.id);
  }
  return issues.map(({ shortId, culprit, fallback: found }) => ({
    shortId,
    culprit,
    ...(found ? { fallback: found } : {}),
  }));
}

if (import.meta.main) {
  const argv = process.argv.slice(2);
  const baseline = (): Baseline =>
    JSON.parse(readFileSync(BASELINE_FILE, 'utf8'));
  if (argv[0] === '--guard') {
    const base = argValue(argv, '--base');
    guardRoutes(loadRoutes(), baseVersion(ROUTES_FILE, base));
    validate(baseline(), baseVersion(BASELINE_FILE, base));
  } else {
    const token = process.env.SENTRY_AUTH_TOKEN;
    const org = process.env.SENTRY_ORG_SLUG ?? process.env.SENTRY_ORG;
    if (!token || !org) {
      console.error(
        'SENTRY_AUTH_TOKEN and SENTRY_ORG_SLUG are required (read-only)'
      );
      process.exit(2);
    }
    const reader = sentryReader(token, org);
    const issues = await resolveFallbacks(
      await measure(reader.page),
      reader.fallback
    );
    const reading = attribute(issues, loadRoutes());
    if (argv[0] === '--reading') {
      const attributedBy = Object.fromEntries(
        issues
          .filter(issue => issue.fallback && union(reading).has(issue.shortId))
          .map(issue => [issue.shortId, issue.fallback])
      );
      console.log(
        JSON.stringify(
          {
            source: `Sentry organization issues API, project ${SETUP.project}`,
            environmentNote:
              'vercel-production is the production tag since JOV-16055 (Dec 18, 2026); production is the legacy tag before it and ages out of the window',
            window: `unresolved issues last seen in the trailing ${SETUP.statsPeriod}`,
            attribution:
              'an issue counts under a step when its culprit, else its latest event transaction tag, URL tag or a sibling error transaction in the same trace, matches one of the step routes in docs/metrics/golden-path-routes.json as a route pattern ([username] = any single non-static segment; query, trailing slash and route groups ignored)',
            overlap:
              'per-step counts overlap: steps that share a route count the same issue (profile-reveal maps the same routes as qualify-chat, so it is not an independent signal); total counts each issue once',
            measuredAt: new Date().toISOString(),
            attributedBy,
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
