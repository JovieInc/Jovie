import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { afterEach, describe, it } from 'node:test';
import {
  queueStorybookSpecs,
  selectStorybookSpecs,
  storySlug,
} from '../storybook-pr-specs.mjs';

const repoRoot = resolve(import.meta.dirname, '..', '..', '..');
const ciYaml = readFileSync(join(repoRoot, '.github/workflows/ci.yml'), 'utf8');
const selectorSource = readFileSync(
  join(repoRoot, 'scripts/lib/storybook-pr-specs.mjs'),
  'utf8'
);
const roots = [];
afterEach(() => {
  for (const root of roots.splice(0))
    rmSync(root, { recursive: true, force: true });
});

// Written, and run by no workflow (JOV-18246). Shrink-only: wire one into
// ci-storybook-surfaces in ci.yml and delete its name, never add one.
const NOT_RUN = `
  account-menu-placement account-surface adaptive-onboarding-draft adaptive-task
  anchored-rail-icons auth-targets button-morph canonical-sidebar
  chat-tooltip-rail control-height dsp-admission entity-identity
  filter-focus home-survey-scroll icon-metrics kbd-motion
  library-density marketing-phone-gallery mobile-shell-swipe onboarding-security-check
  outbound-rail-readiness ovie-inbox pen-chat-row player-continuity
  presence-removal presence-workspace profile-portrait-caption profiles-menu-overlap
  public-playlist-cta-token-parity release-calendar right-rail-push scoped-actions
  sentry-config settings-footer shell-parity sidebar-column
  sidebar-dock-card sidebar-dock sidebar-history sidebar-navigation
  sidebar-shortcut-reveal tour-date-recovery whats-new work-inspector-actions
`
  .trim()
  .split(/\s+/);

function fixture(files) {
  const root = mkdtempSync(join(tmpdir(), 'storybook-pr-specs-'));
  roots.push(root);
  for (const [path, content] of Object.entries(files)) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  return root;
}

const QUEUE = `jobs:
  ci-storybook-surfaces:
    steps:
      - run: |
          pnpm exec playwright test \\
            tests/e2e/storybook-hero.spec.ts \\
            tests/e2e/storybook-badge.spec.ts \\
            --config=playwright.config.storybook.ts
  next-job:
    steps:
      - run: echo tests/e2e/storybook-not-queued.spec.ts
`;

const files = {
  'apps/web/tests/e2e/storybook-hero.spec.ts':
    "await page.goto('/iframe.html?id=marketing-sections-hero--overlong-headline');",
  'apps/web/tests/e2e/storybook-badge.spec.ts':
    "const STORY = 'ui-atoms-badge';\nawait page.goto(`/iframe.html?id=${STORY}--tones`);",
  'apps/web/tests/e2e/storybook-not-queued.spec.ts':
    "'marketing-sections-hero--x'",
  'apps/web/components/marketing/Hero.stories.tsx': [
    "import type { Meta } from '@storybook/react';",
    "import { Hero } from './Hero';",
    "import { Seam } from '@/components/marketing/Seam';",
    "const meta = { title: 'Marketing/Sections/Hero', args: { title: 'Midnight' } };",
  ].join('\n'),
  'apps/web/components/marketing/Hero.tsx': 'export const Hero = 1;',
  'apps/web/components/marketing/Seam.tsx': 'export const Seam = 1;',
  'apps/web/components/marketing/Unrelated.tsx': 'export const U = 1;',
  'packages/ui/atoms/badge.stories.tsx':
    "import { Badge } from './badge';\nexport default { title: 'UI/Atoms/Badge' };",
  'packages/ui/atoms/badge.tsx': 'export const Badge = 1;',
};

describe('storybook PR spec selection (JOV-18056)', () => {
  it('reads exactly the queue job spec list from ci.yml', () => {
    assert.deepEqual(queueStorybookSpecs(QUEUE), [
      'tests/e2e/storybook-hero.spec.ts',
      'tests/e2e/storybook-badge.spec.ts',
    ]);
    const live = queueStorybookSpecs(ciYaml);
    assert.ok(live.includes('tests/e2e/storybook-marketing-h1.spec.ts'));
    assert.ok(live.length >= 20);
  });

  it('slugs titles the way Storybook builds story ids', () => {
    assert.equal(
      storySlug('Marketing/Sections/MarketingPosterHero'),
      'marketing-sections-marketingposterhero'
    );
  });

  it('selects a spec when the PR edits it', () => {
    const root = fixture(files);
    assert.deepEqual(
      selectStorybookSpecs(['apps/web/tests/e2e/storybook-hero.spec.ts'], {
        root,
        ciYaml: QUEUE,
      }),
      ['tests/e2e/storybook-hero.spec.ts']
    );
  });

  it('selects a spec through its story file and the modules that story imports', () => {
    const root = fixture(files);
    for (const changed of [
      'apps/web/components/marketing/Hero.stories.tsx',
      'apps/web/components/marketing/Hero.tsx',
      'apps/web/components/marketing/Seam.tsx',
    ])
      assert.deepEqual(
        selectStorybookSpecs([changed], { root, ciYaml: QUEUE }),
        ['tests/e2e/storybook-hero.spec.ts']
      );
    assert.deepEqual(
      selectStorybookSpecs(['packages/ui/atoms/badge.tsx'], {
        root,
        ciYaml: QUEUE,
      }),
      ['tests/e2e/storybook-badge.spec.ts']
    );
  });

  it('selects nothing for unrelated files and never a spec the queue does not run', () => {
    const root = fixture(files);
    assert.deepEqual(
      selectStorybookSpecs(
        [
          'apps/web/components/marketing/Unrelated.tsx',
          'apps/web/tests/e2e/storybook-not-queued.spec.ts',
        ],
        { root, ciYaml: QUEUE }
      ),
      []
    );
  });

  it('selects the elevation matrix for its story and the shell it imports', () => {
    for (const path of [
      'apps/web/.storybook/stories/elevation-matrix.stories.tsx',
      'apps/web/components/molecules/drawer/EntitySidebarShell.tsx',
    ]) {
      assert.ok(
        selectStorybookSpecs([path]).includes(
          'tests/e2e/storybook-elevation.spec.ts'
        ),
        path
      );
    }
  });

  it('would have run the spec Jovie#29670 broke', () => {
    assert.deepEqual(
      selectStorybookSpecs(
        ['apps/web/components/marketing/MarketingPosterHero.tsx'],
        {
          root: repoRoot,
        }
      ),
      ['tests/e2e/storybook-marketing-h1.spec.ts']
    );
  });

  it('runs a spec when the rules it imports change', () => {
    for (const path of [
      'scripts/lib/rendered-rules.mjs',
      'scripts/lib/rendered-rules.replay.mjs',
    ])
      assert.ok(
        selectStorybookSpecs([path]).includes(
          'tests/e2e/storybook-rendered-rules.spec.ts'
        ),
        path
      );
  });

  it('runs a spec on the pull request that adds it to the queue', () => {
    const line = '            tests/e2e/storybook-rendered-rules.spec.ts \\\n';
    assert.ok(ciYaml.includes(line));
    assert.deepEqual(
      selectStorybookSpecs(['.github/workflows/ci.yml'], {
        baseCiYaml: ciYaml.replace(line, ''),
      }),
      ['tests/e2e/storybook-rendered-rules.spec.ts']
    );
    assert.deepEqual(
      selectStorybookSpecs(['.github/workflows/ci.yml'], {
        baseCiYaml: ciYaml,
      }),
      []
    );
  });

  it('runs a spec on the pull request that deletes its story', () => {
    assert.deepEqual(
      selectStorybookSpecs(['apps/web/gone.stories.tsx'], {
        deletedStories: ["const meta = { title: 'Shell/SidebarDockCards' };"],
      }),
      ['tests/e2e/storybook-rendered-rules.spec.ts']
    );
  });

  it('runs every Storybook browser test that is written', () => {
    const workflows = join(repoRoot, '.github/workflows');
    const elsewhere = readdirSync(workflows)
      .filter(name => name.endsWith('.yml') && name !== 'ci.yml')
      .map(name => readFileSync(join(workflows, name), 'utf8'))
      .join('\n');
    const queue = queueStorybookSpecs(ciYaml);
    const notRun = readdirSync(join(repoRoot, 'apps/web/tests/e2e'))
      .filter(name => /^storybook-.+\.spec\.ts$/.test(name))
      .filter(
        name =>
          !queue.includes(`tests/e2e/${name}`) && !elsewhere.includes(name)
      )
      .map(name => name.replace(/^storybook-|\.spec\.ts$/g, ''));
    assert.deepEqual(
      notRun.sort(),
      [...NOT_RUN].sort(),
      'a Storybook spec only counts once a workflow runs it: add it to ci-storybook-surfaces in ci.yml'
    );
    assert.ok(NOT_RUN.length <= 44, 'this list only shrinks');
  });
});

const workflow = readFileSync(
  join(repoRoot, '.github/workflows/source-validation.yml'),
  'utf8'
).split('\n');

function blockAfter(index) {
  const indent = workflow[index + 1].search(/\S/);
  const body = [];
  for (const line of workflow.slice(index + 1)) {
    if (line.trim() && line.search(/\S/) < indent) break;
    body.push(line.slice(indent));
  }
  return body.join('\n');
}

function stepRun(name) {
  const start = workflow.findIndex(line => line.includes(`- name: ${name}`));
  assert.notEqual(start, -1, name);
  return blockAfter(
    workflow.findIndex(
      (line, index) => index > start && line.trim() === 'run: |'
    )
  );
}

const GIT_READ = blockAfter(workflow.indexOf('  GIT_READ: |'));
const STEPS = [
  'Read the base Storybook spec selector',
  'Select queue Storybook specs this PR touches',
].map(stepRun);

function git(cwd, args) {
  const result = spawnSync('git', args, { cwd, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  return result.stdout.trim();
}

function commitAll(cwd, message) {
  git(cwd, ['add', '-A']);
  git(cwd, ['commit', '-q', '-m', message]);
  return git(cwd, ['rev-parse', 'HEAD']);
}

// The PR branch forks before the selector existed; main has it since.
function oldBranchRepo({ baseHasSelector = true, prFiles = {} } = {}) {
  const root = fixture({ ...files, '.github/workflows/ci.yml': QUEUE });
  git(root, ['init', '-q', '-b', 'main']);
  git(root, ['config', 'user.email', 'storybook@test.local']);
  git(root, ['config', 'user.name', 'Storybook Test']);
  const fork = commitAll(root, 'old main');
  if (baseHasSelector) {
    mkdirSync(join(root, 'scripts/lib'), { recursive: true });
    writeFileSync(
      join(root, 'scripts/lib/storybook-pr-specs.mjs'),
      selectorSource
    );
    commitAll(root, 'add selector');
  }
  git(root, ['update-ref', 'refs/remotes/origin/main', 'HEAD']);
  git(root, ['checkout', '-q', '-b', 'pr', fork]);
  for (const [path, content] of Object.entries({
    'apps/web/components/marketing/Hero.tsx': 'export const Hero = 2;',
    ...prFiles,
  })) {
    mkdirSync(dirname(join(root, path)), { recursive: true });
    writeFileSync(join(root, path), content);
  }
  commitAll(root, 'pr change');
  return root;
}

// The job's checkout: blob:none, so main's selector blob is not on disk.
function partialClone() {
  const source = oldBranchRepo();
  const origin = `${source}-origin.git`;
  const clone = `${source}-clone`;
  roots.push(origin, clone);
  git(tmpdir(), ['clone', '-q', '--bare', source, origin]);
  git(origin, ['config', 'uploadpack.allowFilter', 'true']);
  git(tmpdir(), [
    'clone',
    '-q',
    '--filter=blob:none',
    '--branch',
    'pr',
    `file://${origin}`,
    clone,
  ]);
  const missing = spawnSync(
    'git',
    ['cat-file', '-e', 'origin/main:scripts/lib/storybook-pr-specs.mjs'],
    { cwd: clone, env: { ...process.env, GIT_NO_LAZY_FETCH: '1' } }
  );
  assert.notEqual(missing.status, 0);
  return { clone, origin };
}

// Both steps in order, as Actions runs them; a failed step stops the job.
function runSelection(root) {
  const temp = mkdtempSync(join(tmpdir(), 'storybook-runner-temp-'));
  roots.push(temp);
  const output = join(temp, 'github-output');
  const env = {
    ...process.env,
    BASE_REF: 'main',
    GITHUB_OUTPUT: output,
    RUNNER_TEMP: temp,
    GIT_READ,
    GIT_READ_TOKEN: 'test-token',
  };
  let result;
  let stdout = '';
  for (const script of STEPS) {
    result = spawnSync('bash', ['-c', script], {
      cwd: root,
      encoding: 'utf8',
      env,
    });
    stdout += result.stdout;
    if (result.status !== 0) break;
  }
  const outputs = existsSync(output) ? readFileSync(output, 'utf8') : '';
  return { ...result, stdout, outputs };
}

describe('Source Validation Storybook selection steps (JOV-18056)', () => {
  it('selects from the base selector on a branch older than it and leaves no file behind', () => {
    const root = oldBranchRepo();
    assert.equal(
      existsSync(join(root, 'scripts/lib/storybook-pr-specs.mjs')),
      false
    );
    const result = runSelection(root);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.outputs, 'specs=tests/e2e/storybook-hero.spec.ts\n');
    assert.equal(git(root, ['status', '--porcelain']), '');
  });

  it('ignores a selector the PR edits', () => {
    const root = oldBranchRepo({
      prFiles: { 'scripts/lib/storybook-pr-specs.mjs': '' },
    });
    const result = runSelection(root);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.outputs, 'specs=tests/e2e/storybook-hero.spec.ts\n');
  });

  it('records no specs with a notice when the base has no selector', () => {
    const result = runSelection(oldBranchRepo({ baseHasSelector: false }));
    assert.equal(result.status, 0, result.stderr);
    assert.match(result.stdout, /::notice title=Storybook spec selection::/);
    assert.equal(result.outputs, 'specs=\n');
  });

  it('fails when the base selector fails', () => {
    const root = oldBranchRepo();
    rmSync(join(root, '.github/workflows/ci.yml'));
    const result = runSelection(root);
    assert.notEqual(result.status, 0);
    assert.equal(
      existsSync(join(root, 'scripts/lib/storybook-pr-specs.trusted-base.mjs')),
      false
    );
  });

  it('reads the base selector into a partial clone through GIT_READ', () => {
    const { clone } = partialClone();
    const result = runSelection(clone);
    assert.equal(result.status, 0, result.stderr);
    assert.equal(result.outputs, 'specs=tests/e2e/storybook-hero.spec.ts\n');
  });

  it('fails, without the notice, when main has the selector but it cannot be read', () => {
    const { clone, origin } = partialClone();
    rmSync(origin, { recursive: true, force: true });
    const result = runSelection(clone);
    assert.notEqual(result.status, 0);
    assert.match(
      result.stdout,
      /::error title=Storybook spec selection::.*could not be read/
    );
    assert.doesNotMatch(result.stdout, /::notice/);
    assert.equal(result.outputs, '');
  });
});
