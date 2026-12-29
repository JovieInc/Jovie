import { existsSync, readFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { load } from 'js-yaml';
import { describe, expect, it } from 'vitest';
import {
  assertBaselineAllowlist,
  auditUiStoryCoverage,
  classifyUiPath,
  resolveUiStoryCoverageMode,
  validateUiStoryCoveragePolicy,
} from '../../../../../scripts/ui-story-coverage-policy.mjs';
import { getPublicSurfaceManifestForRuntimeSync } from '../../e2e/utils/public-surface-manifest';

const testDirectory = dirname(fileURLToPath(import.meta.url));
const repositoryRoot = resolve(testDirectory, '../../../../..');
const webWorkspace = resolve(repositoryRoot, 'apps/web');

type ArtifactStep = {
  uses?: string;
  run?: string;
  with?: { path?: string };
};

function packagesConnection(source: string) {
  const { jobs } = load(source) as {
    jobs: Record<string, { steps: ArtifactStep[] }>;
  };
  // Check every producer, regardless of the artifact name. The build and
  // capture uploads have narrow roots and must never bundle another path.
  const paths = new Set([
    '${{ runner.temp }}/nextjs-build.tar',
    '${{ runner.temp }}/visual-suite/',
    'apps/web/test-results/',
  ]);
  return Object.values(jobs).some(job =>
    job.steps.some(step => {
      if (step.uses?.includes('upload') && step.uses.includes('artifact')) {
        return !paths.has(step.with?.path ?? '');
      }
      // Also catch staging inside an otherwise permitted upload root.
      const run = step.run ?? '';
      return (
        /connection\.json|neon-connection|outputs\.connection_file/i.test(
          run
        ) ||
        (/DATABASE_URL|db_url|connection_string|postgres(?:ql)?:\/\//i.test(
          run
        ) &&
          />|\b(?:tee|tar|zip|cp|mv|writeFileSync)\b/.test(run))
      );
    })
  );
}

describe('visual CI harness', () => {
  it('keeps Neon connections out of all Visual Regression artifacts', () => {
    const fixture = (run: string, path: string) => `
jobs:
  setup:
    steps:
      - run: |
          ${run}
      - uses: actions/upload-artifact@v7
        with:
          name: suite-data
          path: ${path}
`;
    const build =
      'tar -cf "$RUNNER_TEMP/nextjs-build.tar" -C apps/web .next/standalone';
    const archive = '${{ runner.temp }}/nextjs-build.tar';
    const pack =
      'jq -n --arg url "$DATABASE_URL" \'{db_url: $url}\' > "$RUNNER_TEMP/visual-neon/connection.json"';
    const connection = '${{ runner.temp }}/visual-neon/connection.json';
    expect(packagesConnection(fixture(pack, connection))).toBe(true);
    expect(packagesConnection(fixture(pack, archive))).toBe(true);
    expect(packagesConnection(fixture(build, connection))).toBe(true);
    const green =
      fixture(build, archive) +
      `
  suite:
    steps:
      - run: bash .github/scripts/visual-neon.sh
        env:
          VISUAL_BRANCH: \${{ needs.setup.outputs.branch_name }}
`;
    expect(packagesConnection(green)).toBe(false);

    const workflow = resolve(
      repositoryRoot,
      '.github/workflows/visual-regression.yml'
    );
    expect(packagesConnection(readFileSync(workflow, 'utf8'))).toBe(false);
  });

  it('does not treat Chromatic as a live visual gate', () => {
    expect(existsSync(resolve(repositoryRoot, 'chromatic.config.json'))).toBe(
      false
    );
    const storybookMain = readFileSync(
      resolve(webWorkspace, '.storybook/main.ts'),
      'utf8'
    );
    const webPackage = JSON.parse(
      readFileSync(resolve(webWorkspace, 'package.json'), 'utf8')
    ) as { devDependencies?: Record<string, string> };

    expect(storybookMain).not.toContain('@chromatic-com/storybook');
    expect(webPackage.devDependencies?.['@chromatic-com/storybook']).toBe(
      undefined
    );
  });

  it('keeps database-backed redirects out of DB-free visual smoke', () => {
    const withoutDatabase = getPublicSurfaceManifestForRuntimeSync({
      database: false,
    }).map(surface => surface.id);
    const withDatabase = getPublicSurfaceManifestForRuntimeSync({
      database: true,
    }).map(surface => surface.id);

    expect(withoutDatabase).not.toContain('profile-shop');
    expect(withoutDatabase).not.toContain('profile-claim');
    expect(withDatabase).toContain('profile-shop');
    expect(withDatabase).toContain('profile-claim');
  });

  it('keeps the profile claim surface on the token-backed claim fixture', () => {
    const claimSurface = getPublicSurfaceManifestForRuntimeSync({
      database: true,
    }).find(surface => surface.id === 'profile-claim');

    expect(claimSurface?.resolvedPath).toBe(
      '/e2eclaimartist/claim?token=e2e-prebuilt-claim-token'
    );
    expect(claimSurface?.resolvedPath).not.toContain('testartist');
    expect(
      claimSurface?.expectedRedirects?.some(pattern =>
        pattern.test('/e2eclaimartist?claim=1')
      )
    ).toBe(true);
  });

  it('keeps the coverage gate blocking only after the recorded activation', () => {
    const policy = JSON.parse(
      readFileSync(
        resolve(repositoryRoot, '.github/ui-story-coverage-policy.json'),
        'utf8'
      )
    );

    expect(validateUiStoryCoveragePolicy(policy)).toEqual(policy);
    expect(
      assertBaselineAllowlist(repositoryRoot, policy).length
    ).toBeLessThanOrEqual(policy.allowlist.length);
    expect(
      resolveUiStoryCoverageMode({
        policy,
        pullRequestNumber: 99_999,
        openedAt: '2026-07-27T00:00:00Z',
      })
    ).toBe('grandfathered');
    expect(
      resolveUiStoryCoverageMode({
        policy,
        pullRequestNumber: 22_700,
        openedAt: '2026-10-23T03:00:00.000Z',
      })
    ).toBe('blocking');
    expect(classifyUiPath('apps/web/lib/backend-only.ts')).toBeNull();
    expect(classifyUiPath('apps/web/components/example/NewCard.tsx')).toBe(
      'component'
    );

    const workflow = readFileSync(
      resolve(repositoryRoot, '.github/workflows/ui-story-coverage-audit.yml'),
      'utf8'
    );
    expect(workflow).toContain(
      'Initial UI coverage rollout must bootstrap in audit mode.'
    );
    expect(workflow).toContain(
      'Base UI coverage policy is only partially installed.'
    );
  });

  it('reports missing UI evidence without hiding harness defects', () => {
    const result = auditUiStoryCoverage({
      root: repositoryRoot,
      changedFiles: ['apps/web/components/example/NewCard.tsx'],
    });

    expect(result.applicable).toBe(true);
    expect(result.clean).toBe(false);
    expect(result.issues).toContainEqual({
      path: 'apps/web/components/example/NewCard.tsx',
      reason: 'changed reusable UI component has no adjacent Storybook story',
    });
    const policy = JSON.parse(
      readFileSync(
        resolve(repositoryRoot, '.github/ui-story-coverage-policy.json'),
        'utf8'
      )
    ) as { allowlist: Array<{ path: string; linearIssue: string }> };
    const baselinePath = policy.allowlist[0]?.path;
    expect(baselinePath).toBeTruthy();
    const allowlisted = auditUiStoryCoverage({
      root: repositoryRoot,
      changedFiles: [baselinePath],
      allowlist: policy.allowlist,
    });
    expect(allowlisted.issues.some(issue => issue.path === baselinePath)).toBe(
      false
    );
  });

  it('rejects blocking rollout without five authoritative clean runs', () => {
    expect(() =>
      validateUiStoryCoveragePolicy({
        schemaVersion: 1,
        owner: 'Gem',
        mode: 'blocking',
        cleanBaselineRunsRequired: 5,
        verifiedCleanRunIds: [1, 2, 3, 4],
        blockingAfter: '2026-07-27T00:00:00Z',
        minimumPullRequestNumber: 15_000,
      })
    ).toThrow('five authoritative clean runs');
  });

  it('grandfathers historical PRs after a proven blocking graduation', () => {
    const policy = {
      schemaVersion: 1,
      owner: 'Gem',
      mode: 'blocking',
      cleanBaselineRunsRequired: 5,
      verifiedCleanRunIds: [101, 102, 103, 104, 105],
      blockingAfter: '2026-07-27T00:00:00Z',
      minimumPullRequestNumber: 15_000,
    };

    expect(
      resolveUiStoryCoverageMode({
        policy,
        pullRequestNumber: 14_999,
        openedAt: '2026-07-28T00:00:00Z',
      })
    ).toBe('grandfathered');
    expect(
      resolveUiStoryCoverageMode({
        policy,
        pullRequestNumber: 15_001,
        openedAt: '2026-07-26T00:00:00Z',
      })
    ).toBe('grandfathered');
    expect(
      resolveUiStoryCoverageMode({
        policy,
        pullRequestNumber: 15_001,
        openedAt: '2026-07-28T00:00:00Z',
      })
    ).toBe('blocking');
  });

  it('keeps the observation workflow outside production and merge readiness', () => {
    const workflow = readFileSync(
      resolve(repositoryRoot, '.github/workflows/ui-story-coverage-audit.yml'),
      'utf8'
    );

    expect(workflow).not.toContain('merge_group:');
    expect(workflow).not.toContain('production-controller');
    expect(workflow).toContain(
      'git show "${base}:scripts/ui-story-coverage-policy.mjs"'
    );
    expect(workflow).toContain('Upload authoritative audit report');
    expect(workflow).toContain(
      'if [ "$mode" = "blocking" ] && [ "$status" -ne 0 ]'
    );
  });

  it('keeps legacy homepage screenshots on document and visual readiness, not network idle', () => {
    const source = readFileSync(
      resolve(webWorkspace, 'tests/e2e/visual-regression.spec.ts'),
      'utf8'
    );
    const start = source.indexOf('async function openHomepageForScreenshot(');
    const end = source.indexOf(
      "test.describe('pricing visual regression'",
      start
    );
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const legacy = source.slice(start, end);
    expect(legacy).not.toContain("waitUntil: 'networkidle'");
    expect(legacy).not.toContain('test.skip(');
    expect(legacy).toContain("waitUntil: 'domcontentloaded'");
    expect(legacy).toContain(
      "expect(response?.status(), 'homepage document must succeed').toBe(200)"
    );
    expect(legacy).toContain("expect(new URL(page.url()).pathname).toBe('/')");
    expect(legacy).toContain("page.getByTestId('marketing-section-hero')");
    expect(legacy).toContain("page.locator('h1').first()");
    expect(legacy).toContain("await waitForVisualReadiness(page, 'homepage')");
    expect(
      legacy.match(/await openHomepageForScreenshot\(page\)/g)
    ).toHaveLength(3);
    expect(legacy.match(/toHaveScreenshot\('homepage-/g)).toHaveLength(3);
  });

  it('waits on fonts and viewport images in the shared visual readiness helper', () => {
    const source = readFileSync(
      resolve(webWorkspace, 'tests/e2e/visual-regression.spec.ts'),
      'utf8'
    );
    const start = source.indexOf('async function waitForVisualReadiness(');
    const end = source.indexOf(
      'async function openHomepageForScreenshot(',
      start
    );
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const helper = source.slice(start, end);
    expect(helper).not.toContain('networkidle');
    expect(helper).toContain('document.fonts.status');
    expect(helper).toContain('image.complete');
    expect(helper).toContain('image.naturalWidth === 0');
    expect(helper).toContain('.toEqual([])');
  });

  it('keeps pricing screenshots on document and visual readiness, not network idle', () => {
    const source = readFileSync(
      resolve(webWorkspace, 'tests/e2e/visual-regression.spec.ts'),
      'utf8'
    );
    const start = source.indexOf("test.describe('pricing visual regression'");
    const end = source.indexOf('\n// JOV-2081', start);
    expect(start).toBeGreaterThanOrEqual(0);
    expect(end).toBeGreaterThan(start);
    const pricing = source.slice(start, end);
    expect(pricing).not.toContain('networkidle');
    expect(pricing.match(/page\.goto\('\/pricing'/g)).toHaveLength(2);
    expect(pricing.match(/waitUntil: 'domcontentloaded'/g)).toHaveLength(2);
    expect(
      pricing.match(
        /expect\(response\?\.status\(\), 'pricing document must succeed'\)\.toBe\(200\)/g
      )
    ).toHaveLength(2);
    expect(
      pricing.match(/await waitForVisualReadiness\(page, 'pricing'\)/g)
    ).toHaveLength(2);
    // Theme switching ships off, so light and dark share one baseline.
    expect(pricing.match(/toHaveScreenshot\('pricing\.png'/g)).toHaveLength(2);
  });

  it('does not gate any homepage viewport navigation on whole-page network idle', () => {
    const source = readFileSync(
      resolve(webWorkspace, 'tests/e2e/visual-regression.spec.ts'),
      'utf8'
    );
    const blockStart = source.indexOf(
      "test.describe('JOV-2081: Viewport matrix — homepage'"
    );
    const blockEnd = source.indexOf(
      "test.describe('JOV-2081: Viewport matrix — /sign-up'",
      blockStart
    );

    expect(blockStart).toBeGreaterThanOrEqual(0);
    expect(blockEnd).toBeGreaterThan(blockStart);

    const homepageViewportBlock = source.slice(blockStart, blockEnd);
    expect(homepageViewportBlock).not.toContain("waitUntil: 'networkidle'");
    const screenshotStart = homepageViewportBlock.indexOf(
      'test(`homepage screenshot at ${viewport.label}px`'
    );
    const screenshotEnd = homepageViewportBlock.indexOf(
      '\n    });',
      screenshotStart
    );

    expect(screenshotStart).toBeGreaterThanOrEqual(0);
    expect(screenshotEnd).toBeGreaterThan(screenshotStart);

    const screenshotCase = homepageViewportBlock.slice(
      screenshotStart,
      screenshotEnd
    );
    expect(screenshotCase).toContain("waitUntil: 'domcontentloaded'");
    expect(screenshotCase).not.toContain("waitUntil: 'networkidle'");
    expect(screenshotCase).toContain(
      "await expect(page.locator('h1').first()).toBeVisible"
    );
  });

  it('does not gate auth modal entry navigation on whole-page network idle', () => {
    const source = readFileSync(
      resolve(webWorkspace, 'tests/e2e/auth-visual.spec.ts'),
      'utf8'
    );
    const helperStart = source.indexOf(
      'async function openInterceptedAuthModal('
    );
    const helperEnd = source.indexOf('\n// --------', helperStart);

    expect(helperStart).toBeGreaterThanOrEqual(0);
    expect(helperEnd).toBeGreaterThan(helperStart);

    const helper = source.slice(helperStart, helperEnd);
    const gotoStart = helper.indexOf("await page.goto('/', {");
    const gotoEnd = helper.indexOf('\n  });', gotoStart);

    expect(gotoStart).toBeGreaterThanOrEqual(0);
    expect(gotoEnd).toBeGreaterThan(gotoStart);

    const gotoCall = helper.slice(gotoStart, gotoEnd);
    expect(gotoCall).toContain("waitUntil: 'domcontentloaded'");
    expect(gotoCall).not.toContain("waitUntil: 'networkidle'");
    expect(source.match(/waitUntil: 'domcontentloaded'/g)).toHaveLength(3);
    expect(source).not.toContain("waitUntil: 'networkidle'");
    expect(helper).toContain("await page.waitForLoadState('networkidle'");
    expect(helper).toMatch(
      /page\s*\.locator\(`a\[href="\$\{APP_ROUTES\.SIGNIN\}"\]:visible`\)/
    );
    expect(helper).toContain("name: 'Open menu'");
    expect(helper).toContain('await mobileMenuButton.isVisible()');
    expect(helper).toContain('await mobileMenuButton.click()');
    expect(helper).not.toContain("getByRole('link', { name:");
  });

  it('gates Storybook screenshots on rendered stories, not network idle', () => {
    const elevationSource = readFileSync(
      resolve(webWorkspace, 'tests/e2e/storybook-elevation.spec.ts'),
      'utf8'
    );
    const faqSource = readFileSync(
      resolve(webWorkspace, 'tests/e2e/storybook-marketing-faq.spec.ts'),
      'utf8'
    );

    for (const source of [elevationSource, faqSource]) {
      expect(source).toContain("waitUntil: 'domcontentloaded'");
      expect(source).not.toContain("waitUntil: 'networkidle'");
    }

    expect(elevationSource).toContain("page.locator('#storybook-root')");
    expect(elevationSource).toContain(
      'await expect(root).toBeVisible({ timeout: STORYBOOK_RENDER_TIMEOUT_MS })'
    );
    expect(elevationSource).toContain(
      'await expect(root).not.toBeEmpty({ timeout: STORYBOOK_RENDER_TIMEOUT_MS })'
    );
    expect(faqSource).toContain(
      'page.locator(\'[data-pen-contract="pAAhw"]\')'
    );
    expect(faqSource).toContain(
      'await expect(section).toBeVisible({ timeout: STORYBOOK_RENDER_TIMEOUT_MS })'
    );
  });
});
