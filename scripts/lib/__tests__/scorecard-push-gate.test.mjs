import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';

// OSSF Scorecard spends about 95 calls of the repo's shared GITHUB_TOKEN
// bucket per run. Run on every main push it was ~45% of the bucket on
// 2026-12-05, which ran dry and turned required merge-group checks red.
// A push scans only when it touches Scorecard's in-repo inputs.
const ROOT = resolve(import.meta.dirname, '../../..');
const SECURITY = /** @type {{ jobs: Record<string, any>, on: any }} */ (
  load(readFileSync(resolve(ROOT, '.github/workflows/security.yml'), 'utf8'))
);
const scorecardIf = String(SECURITY.jobs.scorecard.if);

/**
 * The job condition, for the expression shapes it uses: event-name equality
 * and contains(toJSON(github.event.commits.*.<list>), '<needle>').
 * @param {{ event: string, commits?: Array<Record<string, string[]>> }} ctx
 */
function scorecardRuns({ event, commits = [] }) {
  const lists = { added: [], modified: [], removed: [] };
  for (const key of Object.keys(lists)) {
    lists[key] = JSON.stringify(
      commits.map(commit => commit[key] ?? []),
      null,
      2
    );
  }
  const terms = [...scorecardIf.matchAll(/github\.event_name == '([a-z_]+)'/g)];
  const events = new Set(terms.map(match => match[1]));
  if (events.has(event) && event !== 'push') return true;
  if (event !== 'push') return false;
  return [
    ...scorecardIf.matchAll(
      /contains\(toJSON\(github\.event\.commits\.\*\.(added|modified|removed)\), '([^']+)'\)/g
    ),
  ].some(([, list, needle]) =>
    lists[list].toLowerCase().includes(needle.toLowerCase())
  );
}

describe('OSSF Scorecard push gate', () => {
  it('keeps the weekly schedule and manual dispatch as full scans', () => {
    expect(SECURITY.on.schedule).toEqual([{ cron: '0 14 * * 1' }]);
    expect(scorecardRuns({ event: 'schedule' })).toBe(true);
    expect(scorecardRuns({ event: 'workflow_dispatch' })).toBe(true);
    expect(scorecardRuns({ event: 'pull_request' })).toBe(false);
  });

  it('scans a push that touches workflows, actions, a Dockerfile or the security policy', () => {
    for (const commits of [
      [{ modified: ['.github/workflows/ci.yml'] }],
      [{ added: ['.github/actions/new/action.yml'] }],
      [{ removed: ['.github/workflows/old.yml'] }],
      [{ modified: ['apps/web/page.tsx'] }, { added: ['infra/Dockerfile'] }],
      [{ modified: ['SECURITY.md'] }],
    ]) {
      expect(scorecardRuns({ event: 'push', commits })).toBe(true);
    }
  });

  it('skips a push that changes none of its in-repo inputs', () => {
    // A negated event test (the old `!= 'pull_request'`) admits every push.
    expect(scorecardIf).not.toContain('!=');
    expect(
      scorecardRuns({
        event: 'push',
        commits: [
          { modified: ['apps/web/app/page.tsx', 'docs/github/notes.md'] },
          { added: ['scripts/lib/thing.mjs'], removed: ['README.md'] },
        ],
      })
    ).toBe(false);
  });
});
