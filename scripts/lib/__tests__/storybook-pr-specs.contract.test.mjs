import assert from 'node:assert/strict';
import {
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
});
