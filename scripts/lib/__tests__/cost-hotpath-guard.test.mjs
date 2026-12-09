import { mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';

import {
  byRule,
  cronMinGapMinutes,
  cronRunsPerDay,
  invariantProblems,
  rulesFor,
  tighten,
  violations,
} from '../../cost-hotpath-guard.mjs';

function repo(files) {
  const root = mkdtempSync(join(tmpdir(), 'cost-hotpath-'));
  for (const [file, text] of Object.entries(files)) {
    mkdirSync(join(root, file, '..'), { recursive: true });
    writeFileSync(join(root, file), text);
  }
  return root;
}

describe('cost-hotpath-guard rules', () => {
  it('counts Blob list/head and put without a cache max-age only in @vercel/blob importers', () => {
    const blob =
      "import { head, list, put } from '@vercel/blob';\nawait list();\nawait head(url);\nawait put(k, b);\nawait put(k, b, { cacheControlMaxAge: 31536000 });";
    expect(rulesFor('apps/web/lib/a.ts', blob)).toEqual({
      'blob-list-head': 2,
      'blob-put-no-cache': 1,
    });
    expect(rulesFor('apps/web/lib/b.ts', 'const xs = list();')).toEqual({});
  });

  it('counts polling only where it can reach a metered endpoint', () => {
    expect(
      rulesFor(
        'apps/web/hooks/a.ts',
        "setInterval(() => fetch('/api/x'), 5000);\nuseQuery({ refetchInterval: 10_000 });\nuseQuery({ refetchInterval: false });"
      )
    ).toEqual({ 'interval-polling': 2 });
    expect(
      rulesFor('apps/web/hooks/clock.ts', 'setInterval(tick, 1000);')
    ).toEqual({});
  });

  it('counts force-dynamic and revalidate = 0, ignoring comments, tests and scripts', () => {
    const page =
      "export const dynamic = 'force-dynamic';\nexport const revalidate = 0;\n// export const dynamic = 'force-dynamic';";
    expect(rulesFor('apps/web/app/x/page.tsx', page)).toEqual({
      'force-dynamic': 2,
    });
    expect(rulesFor('apps/web/app/x/page.test.tsx', page)).toEqual({});
    expect(rulesFor('apps/web/scripts/x.ts', page)).toEqual({});
  });

  it('counts workflow steps aimed at production, not comments or staging', () => {
    const wf =
      '      BASE_URL: https://jov.ie\n      # base_url: https://jov.ie\n      base_url: https://staging.jov.ie\n      run: pnpm smoke --url https://www.jov.ie/x';
    expect(rulesFor('.github/workflows/smoke.yml', wf)).toEqual({
      'workflow-prod-target': 2,
    });
  });

  it('flags clock-derived image cache-bust versions only in the image URL layer', () => {
    const layer =
      'export function version(url) {\n  return `${url}?v=${Date.now()}`;\n}\n';
    expect(rulesFor('apps/web/lib/images/versioning.ts', layer)).toEqual({
      'image-version-clock': 1,
    });
    expect(
      rulesFor('apps/web/lib/images/versioning.ts', 'new Date().getTime();')
    ).toEqual({ 'image-version-clock': 1 });
    expect(
      rulesFor('apps/web/lib/images/versioning.ts', 'const v = hash(url);')
    ).toEqual({});
    expect(rulesFor('apps/web/lib/other.ts', layer)).toEqual({});
  });
});

describe('cost-hotpath-guard ratchet', () => {
  it('flags growth and a new file, and only shrinks', () => {
    expect(
      violations(
        { 'force-dynamic|a': 2, 'blob-list-head|b': 1 },
        { 'force-dynamic|a': 1 }
      )
    ).toEqual([
      { rule: 'force-dynamic', file: 'a', found: 2, allowed: 1 },
      { rule: 'blob-list-head', file: 'b', found: 1, allowed: 0 },
    ]);
    expect(
      tighten(
        { 'force-dynamic|a': 1, 'x|new': 5 },
        { 'force-dynamic|a': 3, 'x|gone': 2 }
      )
    ).toEqual({ 'force-dynamic|a': 1 });
    expect(byRule({ 'a|x': 1, 'a|y': 2, 'b|x': 1 })).toEqual({ a: 3, b: 1 });
  });
});

describe('cost-hotpath-guard invariants', () => {
  it('reads cron frequency', () => {
    expect(cronRunsPerDay('*/30 * * * *').runs).toBe(48);
    expect(cronRunsPerDay('0 * * * *').runs).toBe(24);
    expect(cronRunsPerDay('0 9 * * 1').runs).toBe(1);
    expect(cronRunsPerDay('0,15 3 * * *').runs).toBe(2);
    expect(cronMinGapMinutes('*/30 * * * *')).toBe(30);
    expect(cronMinGapMinutes('*/5 * * * *')).toBe(5);
    expect(cronMinGapMinutes('0,15 3 * * *')).toBe(15);
    expect(cronMinGapMinutes('0 9 * * *')).toBe(1440);
  });

  it('fails a too-frequent cron, a raised cron total and a short image cache', () => {
    const root = repo({
      'apps/web/vercel.json': JSON.stringify({
        crons: [
          { path: '/api/cron/a', schedule: '*/5 * * * *' },
          { path: '/api/cron/b', schedule: '0 * * * *' },
        ],
      }),
      'apps/web/next.config.ts': 'images: { minimumCacheTTL: 60 },',
    });
    const { problems, cronRunsPerDay: total } = invariantProblems(root, 100);
    expect(total).toBe(312);
    expect(problems.join('\n')).toMatch(
      /cron \/api\/cron\/a runs every 5 min/u
    );
    expect(problems.join('\n')).toMatch(/above the recorded ceiling of 100/u);
    expect(problems.join('\n')).toMatch(/minimumCacheTTL is 60s/u);
  });

  it('passes the current shape and reads a multiplied TTL', () => {
    const root = repo({
      'apps/web/vercel.json': JSON.stringify({
        crons: [{ path: '/api/cron/a', schedule: '*/30 * * * *' }],
      }),
      'apps/web/next.config.ts':
        'images: { minimumCacheTTL: 60 * 60 * 24 * 365 },',
    });
    expect(invariantProblems(root, 48).problems).toEqual([]);
  });
});
