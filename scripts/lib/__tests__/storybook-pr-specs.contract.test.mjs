import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import {
  existsSync,
  mkdirSync,
  mkdtempSync,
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
});

function selectionStep() {
  const lines = readFileSync(
    join(repoRoot, '.github/workflows/source-validation.yml'),
    'utf8'
  ).split('\n');
  const name = lines.findIndex(line =>
    line.includes('- name: Select queue Storybook specs this PR touches')
  );
  const run = lines.findIndex(
    (line, index) => index > name && line.trim() === 'run: |'
  );
  const indent = lines[run + 1].search(/\S/);
  const body = [];
  for (const line of lines.slice(run + 1)) {
    if (line.trim() && line.search(/\S/) < indent) break;
    body.push(line.slice(indent));
  }
  return body.join('\n');
}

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

function runSelection(root) {
  const output = join(root, '.github-output');
  const result = spawnSync('bash', ['-c', selectionStep()], {
    cwd: root,
    encoding: 'utf8',
    env: { ...process.env, BASE_REF: 'main', GITHUB_OUTPUT: output },
  });
  const outputs = existsSync(output) ? readFileSync(output, 'utf8') : '';
  rmSync(output, { force: true });
  return { ...result, outputs };
}

describe('Source Validation Storybook selection step (JOV-18056)', () => {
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
});
