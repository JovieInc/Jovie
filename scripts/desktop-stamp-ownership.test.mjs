// ci-lane: script-contract-node group=desktop-stamp-evidence
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import {
  enrichStampPr,
  findOpenDesktopStampPr,
  needsMergeableEnrichment,
  stampOwnershipDecision,
} from './desktop-stamp-ownership.mjs';

const repoRoot = join(dirname(fileURLToPath(import.meta.url)), '..');

test('no open stamp creates a new one', () => {
  assert.deepEqual(stampOwnershipDecision(null), {
    action: 'create',
    reason: 'no-open-stamp',
  });
});

test('clean or unknown stamp keeps single-writer ownership', () => {
  for (const mergeable_state of [
    'clean',
    'unstable',
    'blocked',
    'unknown',
    '',
  ]) {
    const decision = stampOwnershipDecision({
      number: 1,
      html_url: 'https://example.test/1',
      mergeable_state,
      labels: [],
      head: { ref: 'cursor/stable-desktop-publish-abc' },
    });
    assert.equal(decision.action, 'keep');
  }
});

test('dirty or behind stamp is superseded', () => {
  for (const mergeable_state of ['dirty', 'behind']) {
    const decision = stampOwnershipDecision({
      number: 25802,
      html_url: 'https://github.com/JovieInc/Jovie/pull/25802',
      mergeable_state,
      labels: [{ name: 'lane-fix-conflict' }],
      head: { ref: 'cursor/stable-desktop-publish-826040ac12cd' },
    });
    assert.equal(decision.action, 'supersede');
    assert.equal(decision.reason, `mergeable_state=${mergeable_state}`);
    assert.equal(decision.number, 25802);
  }
});

test('lane-fix-exhausted stamp is superseded even when mergeable looks clean', () => {
  const decision = stampOwnershipDecision({
    number: 25802,
    mergeable_state: 'clean',
    labels: ['lane-fix-exhausted'],
    html_url: 'https://github.com/JovieInc/Jovie/pull/25802',
  });
  assert.deepEqual(decision, {
    action: 'supersede',
    reason: 'lane-fix-exhausted',
    number: 25802,
    url: 'https://github.com/JovieInc/Jovie/pull/25802',
    headRef: null,
  });
});

test('findOpenDesktopStampPr reads slurped pull pages', () => {
  const matches = findOpenDesktopStampPr(
    [
      [
        {
          base: { ref: 'main' },
          head: {
            ref: 'cursor/stable-desktop-publish-abc',
            repo: { full_name: 'JovieInc/Jovie' },
          },
          number: 9,
        },
        {
          base: { ref: 'main' },
          head: {
            ref: 'feature/other',
            repo: { full_name: 'JovieInc/Jovie' },
          },
          number: 10,
        },
      ],
    ],
    'JovieInc/Jovie'
  );
  assert.equal(matches.length, 1);
  assert.equal(matches[0].number, 9);
});

test('list-endpoint rows without mergeable_state need enrichment (JOV-13856)', () => {
  assert.equal(needsMergeableEnrichment({ number: 25802, labels: [] }), true);
  assert.equal(
    needsMergeableEnrichment({ number: 1, mergeable_state: 'dirty' }),
    false
  );
  assert.equal(needsMergeableEnrichment(null), false);
});

test('enrichStampPr fills mergeable_state from a detail GET', async () => {
  const listRow = {
    number: 25802,
    html_url: 'https://github.com/JovieInc/Jovie/pull/25802',
    labels: [],
    head: { ref: 'cursor/stable-desktop-publish-abc' },
  };
  const calls = [];
  const enriched = await enrichStampPr(listRow, {
    repository: 'JovieInc/Jovie',
    fetchPr: async (repository, number) => {
      calls.push({ repository, number });
      return { mergeable_state: 'dirty', draft: false };
    },
  });
  assert.deepEqual(calls, [{ repository: 'JovieInc/Jovie', number: 25802 }]);
  assert.equal(stampOwnershipDecision(enriched).action, 'supersede');
  assert.equal(
    stampOwnershipDecision(enriched).reason,
    'mergeable_state=dirty'
  );
});

test('enrichStampPr skips the detail GET when mergeable_state is present', async () => {
  let fetched = 0;
  const pr = { number: 1, mergeable_state: 'clean', labels: [] };
  const out = await enrichStampPr(pr, {
    repository: 'JovieInc/Jovie',
    fetchPr: async () => {
      fetched += 1;
      return { mergeable_state: 'dirty' };
    },
  });
  assert.equal(fetched, 0);
  assert.equal(out, pr);
});

test('desktop-release stamp job wires ownership decide + supersede', () => {
  const workflow = readFileSync(
    join(repoRoot, '.github/workflows/desktop-release.yml'),
    'utf8'
  );
  assert.match(workflow, /node scripts\/desktop-stamp-ownership\.mjs decide/);
  assert.match(workflow, /Superseding unlandable desktop stamp/);
  assert.match(
    workflow,
    /bash \.github\/scripts\/gh-api-hold\.sh api -X PATCH/
  );
});

test('desktop stamp retries only a canonical writer WIP-cap refusal', () => {
  const workflow = readFileSync(
    join(repoRoot, '.github/workflows/desktop-release.yml'),
    'utf8'
  );
  const start = workflow.indexOf('          summary="$(cat <<EOF');
  const end = workflow.indexOf('          if [[ ! "$pr_url"', start);
  assert.ok(start >= 0 && end > start);
  const publish = workflow.slice(start, end).replace(/^ {10}/gm, '');
  assert.ok(publish.includes('pr:open open'));

  function run(
    firstStatus,
    retryStatus = 0,
    wipRefusal = true,
    main = 'stamp-base'
  ) {
    const mockWriter = `
      bash() {
        [[ "$1" == '.github/scripts/resolve-main-sha.sh' ]] || return 99
        echo "$MAIN_SHA"
      }
      pnpm() {
        [[ "$*" == *'--expected-head stamp-head --summary'* ]] || return 99
        [[ "$*" == *'--blast-radius-proof fixture-proof'* ]] || return 99
        if [[ "$*" == *'--wip-override'* ]]; then
          echo override >&2
          [[ "$RETRY_STATUS" == 0 ]] || return "$RETRY_STATUS"
        else
          echo ordinary >&2
          if [[ "$FIRST_STATUS" == 3 && "$WIP_REFUSAL" == true ]]; then
            echo 'FAIL  wip-cap: cursor/ already owns 7 open PRs (cap 6).'
          fi
          [[ "$FIRST_STATUS" == 0 ]] || return "$FIRST_STATUS"
        fi
        echo https://github.com/JovieInc/Jovie/pull/123
      }
    `;
    return spawnSync(
      'bash',
      [
        '-euo',
        'pipefail',
        '-c',
        mockWriter + publish + '\necho "published=$pr_url"',
      ],
      {
        encoding: 'utf8',
        env: {
          ...process.env,
          FIRST_STATUS: String(firstStatus),
          RETRY_STATUS: String(retryStatus),
          WIP_REFUSAL: String(wipRefusal),
          GITHUB_WORKSPACE: '/workspace',
          short_sha: 'generation',
          RELEASE_SHA: 'generation',
          release_version: '26.12.0',
          stamp_head: 'stamp-head',
          stamp_base: 'stamp-base',
          REPOSITORY: 'JovieInc/Jovie',
          MAIN_SHA: main,
          proof: 'fixture-proof',
        },
      }
    );
  }

  const advanced = run(0, 0, true, 'new-main');
  assert.equal(advanced.status, 0);
  assert.match(advanced.stdout, /Main advanced after stamp validation/);
  assert.doesNotMatch(advanced.stdout, /published=/);
  assert.equal(advanced.stderr, '');

  const recovered = run(3);
  assert.equal(recovered.status, 0, recovered.stdout + recovered.stderr);
  assert.equal(recovered.stderr, 'ordinary\noverride\n');
  assert.ok(
    recovered.stdout.endsWith(
      'published=https://github.com/JovieInc/Jovie/pull/123\n'
    )
  );

  const normal = run(0);
  assert.equal(normal.status, 0, normal.stdout + normal.stderr);
  assert.equal(normal.stderr, 'ordinary\n');

  for (const status of [1, 3, 75]) {
    const refused = run(status, 0, false);
    assert.notEqual(refused.status, 0);
    assert.equal(refused.stderr, 'ordinary\n');
    assert.doesNotMatch(refused.stdout, /published=/);
  }
  const failedRetry = run(3, 75);
  assert.notEqual(failedRetry.status, 0);
  assert.equal(failedRetry.stderr, 'ordinary\noverride\n');
  assert.doesNotMatch(failedRetry.stdout, /published=/);
});
