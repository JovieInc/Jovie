import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load as parseYaml } from 'js-yaml';
import { afterEach, describe, expect, it } from 'vitest';
import { evaluateFleetRules, isLockedArea } from '../../pr-fleet-rules.mjs';
import { HYGIENE_LIMITS } from '../repo-hygiene-limits.mjs';
import {
  applyBaselineRefresh,
  main,
  planBaselineRefresh,
  readSuiteReceipts,
  renderBaselinePrBody,
} from '../visual-baseline-refresh.mjs';

const REPO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');
const roots = [];

afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

function tempRoot() {
  const root = mkdtempSync(join(tmpdir(), 'visual-baseline-refresh-'));
  roots.push(root);
  return root;
}

function write(path, contents) {
  mkdirSync(dirname(path), { recursive: true });
  writeFileSync(path, contents);
}

/** One downloaded suite artifact, laid out as the matrix job uploads it. */
function suite(root, receipt, baselines = {}) {
  const dir = join(root, 'suites', `visual-suite-${receipt.suite}-1-1`);
  write(join(dir, 'receipt.json'), JSON.stringify(receipt));
  mkdirSync(join(dir, 'baselines'), { recursive: true });
  for (const [file, contents] of Object.entries(baselines))
    write(join(dir, 'baselines', file), contents);
  return dir;
}

/** @returns {any} parsed workflow YAML */
const workflow = () =>
  parseYaml(
    readFileSync(
      join(REPO_ROOT, '.github/workflows/visual-regression.yml'),
      'utf8'
    )
  );

describe('visual baseline refresh (JOV-12638)', () => {
  it('publishes passing suites and lists the failing ones in one PR body', () => {
    const root = tempRoot();
    const snapshots = join(root, 'snapshots');
    write(join(snapshots, 'auth-visual.spec.ts/old.png'), 'old');
    suite(
      root,
      {
        suite: 'auth-visual',
        spec: 'auth-visual.spec.ts',
        outcome: 'success',
        baselines: true,
      },
      { 'old.png': 'new', 'nested/added.png': 'added' }
    );
    suite(
      root,
      {
        suite: 'chat-visual',
        spec: 'chat-visual.spec.ts',
        outcome: 'failure',
        baselines: false,
      },
      { 'leaked.png': 'must not publish' }
    );
    suite(root, {
      suite: 'profile-visual-audit',
      spec: 'profile-visual-audit.spec.ts',
      outcome: 'success',
      baselines: false,
    });
    mkdirSync(join(root, 'suites', 'visual-suite-broken-1-1'));

    const { receipts, invalid } = readSuiteReceipts(join(root, 'suites'));
    const plan = planBaselineRefresh(receipts, invalid);
    expect(plan.publish.map(r => r.suite)).toEqual(['auth-visual']);
    expect(plan.passed.map(r => r.suite)).toEqual([
      'auth-visual',
      'profile-visual-audit',
    ]);
    expect(plan.failing.map(r => r.suite)).toEqual(['chat-visual']);
    expect(invalid).toEqual(['visual-suite-broken-1-1']);

    expect(applyBaselineRefresh(plan, snapshots).sort()).toEqual([
      'auth-visual.spec.ts/nested/added.png',
      'auth-visual.spec.ts/old.png',
    ]);
    expect(
      readFileSync(join(snapshots, 'auth-visual.spec.ts/old.png'), 'utf8')
    ).toBe('new');
    expect(existsSync(join(snapshots, 'chat-visual.spec.ts'))).toBe(false);

    const body = renderBaselinePrBody({
      plan,
      sha: 'c6de50b74d245a3441ffb9743986a93636a82d8a',
      runUrl: 'https://github.com/JovieInc/Jovie/actions/runs/1',
    });
    expect(body).toContain('triggered by c6de50b7');
    expect(body).toContain('Refreshed suites:\n- `auth-visual.spec.ts`');
    expect(body).toContain('- `chat-visual.spec.ts` (failure)');
    expect(body).toContain(
      '- `visual-suite-broken-1-1` (no readable suite receipt)'
    );
    expect(body).not.toContain('profile-visual-audit');
    expect(body).toContain('## Blast radius');
    expect(body).toContain('## Locked areas');
    expect(body).toContain('GBrain: design/design-operating-system');
  });

  it('satisfies Fleet Rules for auth-visual baselines and omits the lock when none apply', () => {
    expect(
      isLockedArea(
        'apps/web/tests/e2e/__snapshots__/auth-visual.spec.ts/signin-page-desktop.png'
      )
    ).toBe(true);
    expect(
      isLockedArea(
        'apps/web/tests/e2e/__snapshots__/storybook-chat-history-switcher.spec.ts/open-dark.png'
      )
    ).toBe(false);

    const storyPlan = planBaselineRefresh([
      {
        suite: 'storybook-chat-history-switcher',
        spec: 'storybook-chat-history-switcher.spec.ts',
        outcome: 'success',
        baselines: true,
        dir: 'unused',
      },
    ]);
    const storyBody = renderBaselinePrBody({
      plan: storyPlan,
      sha: 'abcdef12',
    });
    expect(storyBody).toContain('## Blast radius');
    expect(storyBody).not.toContain('## Locked areas');
    const storyVerdict = evaluateFleetRules({
      pr: {
        title: 'chore: refresh visual regression baselines',
        body: storyBody,
        labels: [],
      },
      files: [
        {
          filename:
            'apps/web/tests/e2e/__snapshots__/storybook-chat-history-switcher.spec.ts/open-dark.png',
          status: 'added',
        },
      ],
    });
    expect(storyVerdict).toEqual({ errors: [], warnings: [] });

    const authPlan = planBaselineRefresh([
      {
        suite: 'auth-visual',
        spec: 'auth-visual.spec.ts',
        outcome: 'success',
        baselines: true,
        dir: 'unused',
      },
    ]);
    const authVerdict = evaluateFleetRules({
      pr: {
        title: 'chore: refresh visual regression baselines',
        body: renderBaselinePrBody({ plan: authPlan, sha: 'abcdef12' }),
        labels: [],
      },
      files: [
        {
          filename:
            'apps/web/tests/e2e/__snapshots__/auth-visual.spec.ts/signin-page-desktop.png',
          status: 'modified',
        },
      ],
    });
    expect(authVerdict).toEqual({ errors: [], warnings: [] });
  });

  it('refuses to publish when the snapshot directory exceeds the file budget', () => {
    const root = tempRoot();
    const snap = join(root, 'snap');
    for (let index = 0; index <= HYGIENE_LIMITS.maxSnapshotFiles; index += 1) {
      write(join(snap, `extra-${index}.png`), 'x');
    }
    suite(root, {
      suite: 'visual-regression',
      spec: 'visual-regression.spec.ts',
      outcome: 'skipped',
      baselines: false,
    });
    expect(() =>
      main(
        [
          '--suites-dir',
          join(root, 'suites'),
          '--snapshot-dir',
          snap,
          '--body-file',
          join(root, 'body.md'),
        ],
        {}
      )
    ).toThrow(/exceed the .*file budget/);
  });

  it('refuses receipts and baselines that could write outside the spec directory', () => {
    const root = tempRoot();
    suite(root, {
      suite: '../escape',
      spec: 'auth-visual.spec.ts',
      outcome: 'success',
      baselines: true,
    });
    suite(root, {
      suite: 'auth-visual',
      spec: '../../etc.spec.ts',
      outcome: 'success',
      baselines: true,
    });
    const { receipts, invalid } = readSuiteReceipts(join(root, 'suites'));
    expect(receipts).toEqual([]);
    expect(invalid).toHaveLength(2);

    const other = tempRoot();
    const dir = suite(
      other,
      {
        suite: 'admin-visual-regression',
        spec: 'admin-visual-regression.spec.ts',
        outcome: 'success',
        baselines: true,
      },
      { 'notes.md': 'not a baseline' }
    );
    const plan = planBaselineRefresh(
      readSuiteReceipts(join(other, 'suites')).receipts
    );
    expect(() => applyBaselineRefresh(plan, join(other, 'snapshots'))).toThrow(
      /non-png/
    );
    rmSync(join(dir, 'baselines', 'notes.md'));
    symlinkSync('/etc/hostname', join(dir, 'baselines', 'link.png'));
    expect(() => applyBaselineRefresh(plan, join(other, 'snapshots'))).toThrow(
      /symlinked/
    );
  });

  it('renders every suite from a schema-only branch rebuilt before seeding (JOV-17969)', () => {
    const setup = workflow().jobs['visual-baseline-setup'];
    const names = setup.steps.map(entry => entry.name);
    const neon = setup.steps.find(entry => entry.id === 'neon-branch');
    expect(neon.uses).toBe('./.github/actions/neon-create-branch-with-retry');
    expect(neon.with.schema_only).toBe('true');
    expect(neon.with.parent_branch).toBeUndefined();

    const prepare = names.indexOf('Prepare synthetic capture database');
    expect(prepare).toBeGreaterThan(names.indexOf('Export DATABASE_URL'));
    expect(prepare).toBeLessThan(
      names.indexOf('Run migrations (ephemeral Neon)')
    );
    expect(setup.steps[prepare].run).toContain(
      'tests/prepare-synthetic-capture-db.ts'
    );
    expect(names.indexOf('Seed admin fixtures')).toBeGreaterThan(
      names.indexOf('Seed public QA fixtures')
    );

    const spec = readFileSync(
      join(REPO_ROOT, 'apps/web/tests/e2e/admin-visual-regression.spec.ts'),
      'utf8'
    );
    expect(spec).toContain('await assertAdminCaptureDatabase()');
    expect(spec).toContain('assertAdminCaptureAccount(session.email)');
    expect(spec).not.toContain('ensureSignedInUser');
  });

  it('stages refreshed baselines only for suites that publish (JOV-17817)', () => {
    const suites = workflow().jobs['visual-regression'];
    const step = name => suites.steps.find(entry => entry.name === name);
    const entries = suites.strategy.matrix.include;
    expect(
      entries.filter(entry => entry.publish === 'false').map(e => e.suite)
    ).toEqual(['desktop-shell-certification']);
    expect(suites.env.SUITE_PUBLISHES).toBe("${{ matrix.publish || 'true' }}");
    expect(step('Upload Playwright results on failure').if).toContain(
      "matrix.publish != 'false'"
    );

    const stage = publishes => {
      const root = tempRoot();
      const spec = 'some-visual.spec.ts';
      write(join(root, 'snapshots', spec, 'page.png'), 'new');
      expect(spawnSync('git', ['init', '-q'], { cwd: root }).status).toBe(0);
      const result = spawnSync(
        'bash',
        ['-c', step('Record suite result and stage refreshed baselines').run],
        {
          cwd: root,
          encoding: 'utf8',
          env: {
            PATH: process.env.PATH,
            RUNNER_TEMP: join(root, 'temp'),
            SNAPSHOT_DIR: 'snapshots',
            REFRESH_MODE: 'true',
            SUITE_NAME: 'some-visual',
            SUITE_SPEC: spec,
            SUITE_UPDATES: 'true',
            SUITE_PUBLISHES: publishes,
            SUITE_OUTCOME: 'success',
          },
        }
      );
      expect(result.stderr).toBe('');
      expect(result.status).toBe(0);
      const out = join(root, 'temp', 'visual-suite');
      return {
        staged: existsSync(join(out, 'baselines', 'page.png')),
        baselines: JSON.parse(readFileSync(join(out, 'receipt.json'), 'utf8'))
          .baselines,
      };
    };
    expect(stage('true')).toEqual({ staged: true, baselines: true });
    expect(stage('false')).toEqual({ staged: false, baselines: false });
  });

  it('writes the PR body from the CLI even when no suite passed', () => {
    const root = tempRoot();
    suite(root, {
      suite: 'visual-regression',
      spec: 'visual-regression.spec.ts',
      outcome: 'skipped',
      baselines: false,
    });
    const bodyFile = join(root, 'body.md');
    const { written } = main(
      [
        '--suites-dir',
        join(root, 'suites'),
        '--snapshot-dir',
        join(root, 'snap'),
        '--body-file',
        bodyFile,
      ],
      { GITHUB_SHA: 'abcdef1234567890' }
    );
    expect(written).toEqual([]);
    const body = readFileSync(bodyFile, 'utf8');
    expect(body).toContain('Refreshed suites:\n- none');
    expect(body).toContain('- `visual-regression.spec.ts` (skipped)');
    expect(() => main(['--suites-dir', root])).toThrow(
      /missing --snapshot-dir/
    );
  });

  it('runs every visual spec as its own fail-fast:false matrix entry with one combined refresh PR', () => {
    const { jobs } = workflow();
    const suites = jobs['visual-regression'];
    expect(suites.strategy['fail-fast']).toBe(false);
    const matrix = suites.strategy.matrix.include;
    // The app crawl shares this seed and build but owns no baselines: one
    // capture file, run for a heavy and an empty catalog (JOV-17993).
    const crawls = matrix.filter(entry => entry.captures === 'true');
    expect(crawls.map(entry => entry.suite)).toEqual([
      'app-crawl-heavy',
      'app-crawl-empty',
    ]);
    for (const entry of crawls) {
      expect(entry.spec).toBe('app-crawl.capture.ts');
      expect(entry.update).toBe('false');
      for (const file of [`tests/e2e/${entry.spec}`, entry.config]) {
        expect(existsSync(join(REPO_ROOT, 'apps/web', file))).toBe(true);
      }
    }
    const entries = matrix.filter(entry => entry.captures !== 'true');
    expect(entries.map(entry => entry.spec)).toEqual([
      'visual-regression.spec.ts',
      'auth-visual.spec.ts',
      'profile-visual-audit.spec.ts',
      'chat-visual.spec.ts',
      'electron-titlebar-geometry.spec.ts',
      'desktop-shell-certification.spec.ts',
      'admin-visual-regression.spec.ts',
      'desktop-app-screens.spec.ts',
      'desktop-app-heavy-catalog-screens.spec.ts',
      'storybook-elevation.spec.ts',
      'storybook-chat-history-switcher.spec.ts',
      'storybook-menu-family.spec.ts',
      'storybook-audience-table.spec.ts',
    ]);
    for (const entry of entries) {
      expect(
        existsSync(join(REPO_ROOT, 'apps/web/tests/e2e', entry.spec))
      ).toBe(true);
      expect(entry.suite).toBe(entry.spec.replace(/\.spec\.ts$/, ''));
    }
    // Capture-only suites never write baselines.
    expect(
      entries.filter(entry => entry.update !== 'true').map(entry => entry.suite)
    ).toEqual([
      'profile-visual-audit',
      'electron-titlebar-geometry',
      'desktop-app-heavy-catalog-screens',
    ]);
    // The whole job never stops on a red suite, and every entry reports.
    expect(suites.if).toContain('!cancelled()');
    const record = suites.steps.find(
      step => step.name === 'Upload suite result'
    );
    expect(record.if).toContain('always()');

    const publish = jobs['publish-baselines'];
    expect(publish.needs).toEqual(['visual-regression']);
    expect(publish.if).toContain('!cancelled()');
    expect(publish.if).toContain("github.ref == 'refs/heads/main'");
    const runs = publish.steps.map(step => step.run ?? '').join('\n');
    expect(runs).toContain('node scripts/lib/visual-baseline-refresh.mjs');
    expect(runs.match(/gh pr create/g)).toHaveLength(1);
    expect(runs).toContain(
      '--body-file "$RUNNER_TEMP/visual-baseline-pr-body.md"'
    );
    expect(JSON.stringify(jobs['approved-homepage-baselines'])).toContain(
      '--grep homepage'
    );
    expect(Object.keys(jobs).at(-1)).toBe('report-scheduled-failure');
  });
});
