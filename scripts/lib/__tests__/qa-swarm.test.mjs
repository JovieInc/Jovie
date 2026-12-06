// ci-lane: script-contract-vitest
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  realpathSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import {
  enqueueForEve,
  isP0Finding,
  shouldFastTrack,
  writeRemediationManifest,
} from '../../qa-swarm/autonomy.mjs';
import {
  buildGbrainSlug,
  persistGbrainFinding,
} from '../../qa-swarm/gbrain.mjs';
import { buildEnrichedIssueBody } from '../../qa-swarm/linear.mjs';
import { getQaSwarmPaths, getRepoRoot } from '../../qa-swarm/paths.mjs';
import { proposeQaSwarmFindings } from '../../qa-swarm/propose.mjs';
import {
  getRecipeByCommand,
  QA_SWARM_RECIPES,
} from '../../qa-swarm/registry.mjs';
import {
  isQaSwarmFinding,
  isQaSwarmProposeInput,
  QA_SWARM_RECIPE_IDS,
} from '../../qa-swarm/types.mjs';
const tempRoots = [];

// Scope the shared Linear cooldown state to a per-suite temp dir (JOV-8909).
// Without this, the suite's own rate-limited fixture publishes a >=60s
// cooldown for the well-known test credential into the real user state root,
// and any later qa-swarm run (same process or a sibling control stage —
// control stages are separate processes) fails 'linear rate limited'. This
// matches the isolation pattern already used by golden-path-lock and
// linear-cooldown tests.
let previousCooldownStateDir;
let cooldownStateDir;

beforeEach(() => {
  previousCooldownStateDir = process.env.LINEAR_COOLDOWN_STATE_DIR;
  cooldownStateDir = mkdtempSync(path.join(tmpdir(), 'qa-swarm-cooldown-'));
  process.env.LINEAR_COOLDOWN_STATE_DIR = cooldownStateDir;
});

function linearFinding(id, title) {
  return /** @type {const} */ ({
    id,
    recipeId: 'diff-review',
    title,
    summary: 'Canonical Linear intake must precede remediation dispatch.',
    priority: 'P0',
    kind: 'objective',
    evidencePaths: [],
  });
}

function jsonResponse(data, status = 200) {
  return {
    ok: status >= 200 && status < 300,
    status,
    json: async () => data,
    text: async () => JSON.stringify(data),
  };
}

afterEach(() => {
  vi.unstubAllGlobals();
  delete process.env.LINEAR_API_KEY;
  if (previousCooldownStateDir === undefined) {
    delete process.env.LINEAR_COOLDOWN_STATE_DIR;
  } else {
    process.env.LINEAR_COOLDOWN_STATE_DIR = previousCooldownStateDir;
  }
  if (cooldownStateDir) {
    rmSync(cooldownStateDir, { recursive: true, force: true });
    cooldownStateDir = undefined;
  }
  while (tempRoots.length > 0) {
    const root = tempRoots.pop();
    if (root) {
      rmSync(root, { recursive: true, force: true });
    }
  }
});

function makeTempRepo() {
  const repoRoot = mkdtempSync(path.join(tmpdir(), 'qa-swarm-test-'));
  // Anchor getRepoRoot() to the fixture itself (JOV-8909): the discovery walk
  // in qa-swarm/paths.mjs stops at the first .git OR package.json above the
  // cwd, so a bare temp dir under a shared /tmp that carries an unrelated
  // marker (seen on macOS) hijacked the fixture root. Writing a marker here
  // makes the fixture hermetic regardless of its ancestors.
  writeFileSync(path.join(repoRoot, 'package.json'), '{}\n');
  tempRoots.push(repoRoot);
  const originalCwd = process.cwd();
  process.chdir(repoRoot);
  return {
    repoRoot,
    restore() {
      process.chdir(originalCwd);
    },
  };
}

it('resolves the fixture root itself when a parent temp dir holds a foreign git marker', () => {
  // Regression for macOS portability (JOV-8909): a shared /tmp containing an
  // unrelated .git or package.json must not hijack getRepoRoot() for a
  // fixture repo. The environment override makes the fixture's own
  // mkdtemp land inside a deliberately contaminated parent.
  const contaminatedParent = mkdtempSync(
    path.join(tmpdir(), 'qa-swarm-contaminated-')
  );
  mkdirSync(path.join(contaminatedParent, '.git'), { recursive: true });
  const originalTmpdir = process.env.TMPDIR;
  process.env.TMPDIR = contaminatedParent;
  const { repoRoot, restore } = makeTempRepo();
  try {
    // process.cwd() on macOS is the real path (/private/var), while mkdtemp
    // returns the /var symlink path. Same directory; the contaminated parent
    // must still not win.
    expect(realpathSync(getRepoRoot())).toBe(realpathSync(repoRoot));
    expect(realpathSync(getQaSwarmPaths().repoRoot)).toBe(
      realpathSync(repoRoot)
    );
  } finally {
    restore();
    if (originalTmpdir === undefined) {
      delete process.env.TMPDIR;
    } else {
      process.env.TMPDIR = originalTmpdir;
    }
    rmSync(contaminatedParent, { recursive: true, force: true });
  }
});

describe('qa-swarm registry', () => {
  it('defines six recipes with matching slash-command files', () => {
    expect(QA_SWARM_RECIPES).toHaveLength(6);

    for (const recipe of QA_SWARM_RECIPES) {
      const commandPath = path.join(
        process.cwd(),
        '.claude',
        'commands',
        `${recipe.command}.md`
      );
      expect(existsSync(commandPath)).toBe(true);
      expect(getRecipeByCommand(recipe.command).id).toBe(recipe.id);
    }
  });
});

describe('qa-swarm enriched linear issues', () => {
  it('builds canonical follow-up shape with recipe enrichment', () => {
    const body = buildEnrichedIssueBody(
      {
        id: 'auth-500',
        recipeId: 'diff-review',
        title: 'Auth gate returns 500',
        summary: 'Signed-in dashboard routes fail with 500 after proxy change.',
        priority: 'P0',
        kind: 'objective',
        evidencePaths: ['apps/web/proxy.ts'],
        reproduction: 'pnpm run dev:web:fast then open /app',
      },
      {
        recipeId: 'diff-review',
        runId: 'qa-swarm-run-1',
        sourceIssue: 'JOV-3212',
        gbrainSlug: 'qa-swarm/diff-review/2026-06-20/auth-500',
      }
    );

    expect(body).toContain('## Source');
    expect(body).toContain('## Follow-up');
    expect(body).toContain('## Why it matters');
    expect(body).toContain('## Classification');
    expect(body).toContain('Required');
    expect(body).toContain('## QA swarm enrichment');
    expect(body).toContain('Recipe: Diff-review swarm');
    expect(body).toContain('Priority: P0');
    expect(body).toContain(
      'gbrain: `qa-swarm/diff-review/2026-06-20/auth-500`'
    );
  });
});

describe('qa-swarm autonomy', () => {
  it('fast-tracks P0 findings even when Eve is enabled', () => {
    const finding = {
      id: 'billing-regression',
      recipeId: 'explore',
      title: 'Checkout broken',
      summary: 'Stripe checkout returns payment error for all Pro users.',
      priority: 'P0',
      kind: 'objective',
      evidencePaths: [],
    };

    expect(isP0Finding(finding)).toBe(true);
    expect(shouldFastTrack(finding, true)).toBe(true);
  });

  it('fast-tracks flake findings that are P1-equivalent when Eve is enabled', () => {
    const finding = {
      id: 'flake-regression',
      recipeId: 'flaky-hunter',
      title: 'Repro flaky test',
      summary: 'Intermittent CI timeout on analytics.',
      priority: 'P1',
      kind: 'flake',
      evidencePaths: ['tests/e2e/dashboard.spec.ts'],
    };

    expect(isP0Finding(finding)).toBe(true);
    expect(shouldFastTrack(finding, true)).toBe(true);
  });

  it('queues non-P0 findings for Eve when enabled', () => {
    const finding = {
      id: 'spacing-nit',
      recipeId: 'vision-critique',
      title: 'Toolbar spacing',
      summary: 'Toolbar padding is 2px tighter than reference.',
      priority: 'P2',
      kind: 'taste',
      evidencePaths: ['screenshots/toolbar.png'],
      polishScore: 7,
    };

    expect(shouldFastTrack(finding, true)).toBe(false);
  });
});

describe('qa-swarm propose pipeline', () => {
  it('creates exactly one Linear record before fast-track dispatch', async () => {
    const { restore } = makeTempRepo();
    process.env.LINEAR_API_KEY = 'linear-test-key';
    const fetchSpy = vi.fn(async (_url, init) => {
      const payload = JSON.parse(init.body);
      if (payload.query.includes('query Teams')) {
        return jsonResponse({
          data: { teams: { nodes: [{ id: 'team-1', key: 'JOV' }] } },
        });
      }
      if (payload.query.includes('query TeamLabels')) {
        return jsonResponse({ data: { team: { labels: { nodes: [] } } } });
      }
      return jsonResponse({
        data: {
          issueCreate: {
            success: true,
            issue: {
              id: 'linear-1',
              identifier: 'JOV-1000',
              url: 'https://linear.app/jovie/issue/JOV-1000',
            },
          },
        },
      });
    });
    vi.stubGlobal('fetch', fetchSpy);

    try {
      const summary = await proposeQaSwarmFindings({
        recipeId: 'diff-review',
        findings: [
          linearFinding('linear-only-fast-track', 'Linear-only fast track'),
        ],
      });

      const mutations = fetchSpy.mock.calls
        .map(([, init]) => JSON.parse(init.body))
        .filter(payload => payload.query.includes('mutation Create('));
      expect(mutations).toHaveLength(1);
      expect(summary.fastTrackedCount).toBe(1);
      expect(summary.proposed[0]).toMatchObject({
        linear: { identifier: 'JOV-1000' },
      });
      expect(summary.proposed[0]).not.toHaveProperty('github');
    } finally {
      restore();
    }
  });

  it('fails closed without remediation dispatch when Linear is rate-limited', async () => {
    const { restore } = makeTempRepo();
    process.env.LINEAR_API_KEY = 'linear-test-key';
    vi.stubGlobal(
      'fetch',
      vi.fn(async () => ({
        ok: false,
        status: 429,
        text: async () => 'rate limited',
      }))
    );

    try {
      const summary = await proposeQaSwarmFindings({
        recipeId: 'diff-review',
        eveEnabled: true,
        findings: [linearFinding('linear-rate-limit', 'Linear rate limit')],
      });

      expect(summary.fastTrackedCount).toBe(0);
      expect(summary.eveQueuedCount).toBe(0);
      expect(summary.proposed[0].linear).toMatchObject({
        success: false,
        queued: true,
      });
    } finally {
      restore();
    }
  });

  it.each(['../escape', 'nested/run', 'nested\\run', '/tmp/escape', '.'])(
    'rejects hostile run id %s before creating run artifacts',
    async runId => {
      const { repoRoot, restore } = makeTempRepo();

      try {
        await expect(
          proposeQaSwarmFindings({
            recipeId: 'diff-review',
            runId,
            dryRun: true,
            findings: [
              {
                id: 'hostile-run-id',
                recipeId: 'diff-review',
                title: 'Hostile run id',
                summary: 'Must be rejected before filesystem writes.',
                priority: 'P1',
                kind: 'objective',
                evidencePaths: [],
              },
            ],
          })
        ).rejects.toThrow(/one safe path segment/);
        expect(existsSync(path.join(repoRoot, '.context'))).toBe(false);
      } finally {
        restore();
      }
    }
  );

  it('persists gbrain pages, remediation manifests, and eve queue entries', async () => {
    const { repoRoot, restore } = makeTempRepo();

    try {
      const summary = await proposeQaSwarmFindings({
        recipeId: 'flaky-hunter',
        dryRun: true,
        eveEnabled: true,
        findings: [
          {
            id: 'flake-dashboard-health',
            recipeId: 'flaky-hunter',
            title: 'Dashboard health flake',
            summary:
              'dashboard-pages-health fails intermittently on analytics.',
            priority: 'P0',
            kind: 'flake',
            evidencePaths: [
              'apps/web/tests/e2e/dashboard-pages-health.spec.ts',
            ],
            reproduction:
              'cd apps/web && pnpm playwright test tests/e2e/dashboard-pages-health.spec.ts --repeat-each=3',
          },
          {
            id: 'minor-copy',
            recipeId: 'flaky-hunter',
            title: 'Copy drift',
            summary: 'Non-blocking copy mismatch in empty state.',
            priority: 'P2',
            kind: 'taste',
            evidencePaths: [],
          },
        ],
      });

      const paths = getQaSwarmPaths(repoRoot);
      expect(summary.proposedCount).toBe(2);
      expect(summary.fastTrackedCount).toBe(1);
      expect(summary.eveQueuedCount).toBe(1);

      const gbrainQueue = readFileSync(paths.gbrainQueuePath, 'utf8')
        .trim()
        .split('\n');
      expect(gbrainQueue).toHaveLength(2);

      const remediationPath = path.join(
        paths.remediationRoot,
        'flake-dashboard-health.json'
      );
      expect(existsSync(remediationPath)).toBe(true);

      const eveQueue = readFileSync(paths.eveQueuePath, 'utf8')
        .trim()
        .split('\n');
      expect(eveQueue).toHaveLength(1);

      const slug = buildGbrainSlug(
        {
          id: 'flake-dashboard-health',
          recipeId: 'flaky-hunter',
          title: 'Dashboard health flake',
          summary: 'x',
          priority: 'P0',
          kind: 'flake',
          evidencePaths: [],
        },
        { recipeId: 'flaky-hunter', runId: summary.runId }
      );
      expect(slug).toContain('qa-swarm/flaky-hunter/');
    } finally {
      restore();
    }
  });

  it('writes gbrain markdown pages for each finding', () => {
    const { repoRoot, restore } = makeTempRepo();

    try {
      const result = persistGbrainFinding(
        {
          id: 'vision-home-jank',
          recipeId: 'vision-critique',
          title: 'Homepage hero jank',
          summary: 'Hero CTA shifts 12px on load.',
          priority: 'P1',
          kind: 'objective',
          evidencePaths: ['screenshots/home.png'],
          polishScore: 4,
        },
        { recipeId: 'vision-critique', runId: 'run-vision-1' }
      );

      expect(existsSync(result.pagePath)).toBe(true);
      const page = readFileSync(result.pagePath, 'utf8');
      expect(page).toContain('Polish score: 4/10');
      expect(page).toContain('Homepage hero jank');

      const paths = getQaSwarmPaths(repoRoot);
      expect(existsSync(paths.gbrainQueuePath)).toBe(true);
    } finally {
      restore();
    }
  });

  it('continues when Eve is disabled by still fast-tracking P0', async () => {
    const { restore } = makeTempRepo();

    try {
      const summary = await proposeQaSwarmFindings({
        recipeId: 'diff-review',
        dryRun: true,
        eveEnabled: false,
        findings: [
          {
            id: 'crash-on-save',
            recipeId: 'diff-review',
            title: 'Save crash',
            summary: 'Profile save throws uncaught exception.',
            priority: 'P0',
            kind: 'objective',
            evidencePaths: [],
          },
        ],
      });

      expect(summary.fastTrackedCount).toBe(1);
      expect(summary.eveQueuedCount).toBe(0);
    } finally {
      restore();
    }
  });

  it('validates propose input with matching recipe ids and typed optional fields', () => {
    const findings = [
      {
        id: 'invalid-metadata',
        recipeId: 'diff-review',
        title: 'Title',
        summary: 'Summary',
        priority: 'P1',
        kind: 'objective',
        evidencePaths: ['path'],
        reproduction: 123,
      },
    ];

    expect(
      isQaSwarmProposeInput({
        recipeId: 'diff-review',
        findings,
      })
    ).toBe(false);

    expect(
      isQaSwarmProposeInput({
        recipeId: 'diff-review',
        findings: [
          {
            id: 'bad-recipe-id',
            recipeId: QA_SWARM_RECIPE_IDS[1],
            title: 'Title',
            summary: 'Summary',
            priority: 'P1',
            kind: 'objective',
            evidencePaths: ['path'],
          },
        ],
      })
    ).toBe(false);

    expect(
      isQaSwarmFinding({
        id: 'good',
        recipeId: QA_SWARM_RECIPE_IDS[0],
        title: 'Good',
        summary: 'ok',
        priority: 'P1',
        kind: 'taste',
        evidencePaths: ['path'],
        metadata: {},
        polishScore: 9,
        surface: 'homepage',
      })
    ).toBe(true);
  });
});

describe('qa-swarm eve queue helper', () => {
  it('appends a durable Eve curation entry', () => {
    const { repoRoot, restore } = makeTempRepo();

    try {
      enqueueForEve(
        {
          id: 'taste-queue-1',
          recipeId: 'design-jury',
          title: 'Raycast depth',
          summary:
            'Card elevation should borrow Raycast depth, not consumer chrome.',
          priority: 'P2',
          kind: 'taste',
          evidencePaths: ['screenshots/dashboard.png'],
          referenceComp: 'Raycast',
        },
        { gbrainSlug: 'qa-swarm/design-jury/2026-06-20/taste-queue-1' }
      );

      const paths = getQaSwarmPaths(repoRoot);
      const entry = JSON.parse(readFileSync(paths.eveQueuePath, 'utf8').trim());
      expect(entry.findingId).toBe('taste-queue-1');
      expect(entry.referenceComp).toBeUndefined();
      expect(entry.gbrainSlug).toBe(
        'qa-swarm/design-jury/2026-06-20/taste-queue-1'
      );
    } finally {
      restore();
    }
  });

  it('writes remediation manifest with verification commands', () => {
    const { restore } = makeTempRepo();

    try {
      const manifestPath = writeRemediationManifest(
        {
          id: 'p0-auth',
          recipeId: 'explore',
          title: 'Auth broken',
          summary: 'Loopback auth bypass fails on /app.',
          priority: 'P0',
          kind: 'objective',
          evidencePaths: [],
        },
        {
          recipeId: 'explore',
          linearIssueUrl: 'https://linear.app/jovie/issue/JOV-999',
        }
      );

      const manifest = JSON.parse(readFileSync(manifestPath, 'utf8'));
      expect(manifest.profile).toBe('coder');
      expect(manifest.verificationCommands).toContain(
        'pnpm run test:web:smoke'
      );
      expect(manifest.linearIssueUrl).toBe(
        'https://linear.app/jovie/issue/JOV-999'
      );
    } finally {
      restore();
    }
  });
});
