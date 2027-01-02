import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { normalizeStories } from 'storybook/internal/common';
import { StoryIndexGenerator } from 'storybook/internal/core-server';
import { loadCsf, NoMetaError } from 'storybook/internal/csf-tools';
import { afterEach, describe, expect, it, vi } from 'vitest';
import storybookConfig, {
  storybookAddonsForEnvironment,
  storybookFrameworkForEnvironment,
  storybookStyleAliasesForEnvironment,
} from '../../../.storybook/main';

describe('Storybook next-themes resolution', () => {
  afterEach(() => vi.unstubAllEnvs());

  it('keeps automatic a11y enabled outside dedicated manual Axe suites', () => {
    expect(storybookAddonsForEnvironment(false, false)).toContain(
      '@storybook/addon-a11y'
    );
    expect(storybookAddonsForEnvironment(true, false)).toEqual([]);
    expect(storybookAddonsForEnvironment(false, true)).not.toContain(
      '@storybook/addon-a11y'
    );
  });

  it('uses manual Axe mode only when explicitly enabled', () => {
    vi.stubEnv('JOVIE_STORYBOOK_MANUAL_AXE', '1');
    expect(storybookAddonsForEnvironment(false)).not.toContain(
      '@storybook/addon-a11y'
    );

    for (const disabled of ['0', 'true', '']) {
      vi.stubEnv('JOVIE_STORYBOOK_MANUAL_AXE', disabled);
      expect(storybookAddonsForEnvironment(false)).toContain(
        '@storybook/addon-a11y'
      );
    }
  });

  it('keeps the full story catalog when Playwright owns the Axe scans', async () => {
    vi.stubEnv('JOVIE_LIVE_STORYBOOK_CERT', '0');
    vi.stubEnv('JOVIE_STORYBOOK_MANUAL_AXE', '1');
    vi.resetModules();
    const { default: manualConfig } = await import('../../../.storybook/main');

    expect(manualConfig.addons).not.toContain('@storybook/addon-a11y');
    expect(manualConfig.stories).toEqual([
      './stories/**/*.stories.@(js|jsx|ts|tsx|mdx)',
      '../components/**/!(ReleaseLandingPage).stories.@(js|jsx|ts|tsx|mdx)',
      {
        directory: '../app/r',
        files: '[[]slug[]]/ReleaseLandingPage{,.states}.stories.tsx',
      },
      '../app/billing/cancel/CheckoutExitView.stories.tsx',
      '../app/billing/success/CheckoutSuccessClient.stories.tsx',
      '../app/billing/youtube-thumbnails/YoutubeThumbnailCheckoutClient.stories.tsx',
      '../app/claim/ClaimArtistSearch.stories.tsx',
      '../app/claim/page.stories.tsx',
      '../app/claim/status/ClaimStatusScreen.stories.tsx',
      '../app/claim/status/CopyProofText.stories.tsx',
      '../app/claim/status/GetCodeForm.stories.tsx',
      '../app/claim/status/ProofForm.stories.tsx',
      '../app/onboarding/checkout/OnboardingCheckoutClient.stories.tsx',
      '../app/waitlist/ReturningAdmissionCheck.stories.tsx',
      '../app/desktop-auth/DesktopAuthPhoneStep.stories.tsx',
      {
        directory: '../app/drop',
        files: '[[]token[]]/not-found.stories.tsx',
      },
      {
        directory: '../app/app',
        files: '[(]shell[)]/DashboardLoadTracker.stories.tsx',
      },
      {
        directory: '../app/app',
        files: '[(]shell[)]/admin/investors/page.states.stories.tsx',
      },
      {
        directory: '../app/app',
        files: '[(]shell[)]/admin/investors/TokenCopyButton.stories.tsx',
      },
      {
        directory: '../app/app',
        files:
          '[(]shell[)]/admin/platform-connections/PlatformConnectionsClient.stories.tsx',
      },
      {
        directory: '../app/app',
        files: '[(]shell[)]/chat/ChatEntityRightPanelHost.stories.tsx',
      },
      {
        directory: '../app/app',
        files: '[(]shell[)]/library/ReleaseDraftCopies.stories.tsx',
      },
      {
        directory: '../app/app',
        files: '[(]shell[)]/library/kit-artboard/KitArtboard.stories.tsx',
      },
      '../../../packages/ui/**/*.stories.@(js|jsx|ts|tsx|mdx)',
    ]);
  });

  it('indexes the release CSF sources when a forwarding story would crash indexing', async () => {
    const workingDir = process.cwd();
    const globOptions = {
      workingDir,
      configDir: resolve(workingDir, '.storybook'),
    };
    const barrel = resolve(
      workingDir,
      'components/organisms/ReleaseLandingPage.stories.tsx'
    );
    const readStory = (file: string) =>
      loadCsf(readFileSync(file, 'utf8'), {
        fileName: file,
        makeTitle: title => title,
      }).parse();

    const [oldSpecifier] = normalizeStories(
      ['../components/**/*.stories.@(js|jsx|ts|tsx|mdx)'],
      globOptions
    );
    const oldMatches = await StoryIndexGenerator.findMatchingFiles(
      oldSpecifier,
      workingDir
    );
    expect(oldMatches).toHaveProperty([barrel]);
    expect(() => readStory(barrel)).toThrow(NoMetaError);

    if (!Array.isArray(storybookConfig.stories)) {
      throw new Error('Expected the full Storybook catalog');
    }
    const catalog = normalizeStories(storybookConfig.stories, globOptions);
    const matches = await StoryIndexGenerator.findMatchingFilesForSpecifiers(
      catalog,
      workingDir
    );
    const indexedFiles = matches.flatMap(([, files]) => Object.keys(files));
    expect(indexedFiles).not.toContain(barrel);
    expect(indexedFiles).toContain(
      resolve(
        workingDir,
        'app/app/(shell)/admin/investors/page.states.stories.tsx'
      )
    );

    const releaseStoryExports = {
      'ReleaseLandingPage.stories.tsx': ['Web196LegacyFallback'],
      'ReleaseLandingPage.states.stories.tsx': [
        'Empty',
        'ErrorClaimBanner',
        'Partial',
        'LongContent',
        'Rtl',
        'WheelOneService',
        'WheelTwoServices',
        'WheelThreeServices',
        'WheelFiveServices',
        'WheelNineServices',
        'WheelPandoraToYouTubeMusic',
        'LinkWithoutProfile',
        'FanClaimMenu',
        'ClaimedTrackOnAlbum',
        'GetAlerts',
        'ReturningFanSeesAlertsOnce',
      ],
    };
    for (const [file, exports] of Object.entries(releaseStoryExports)) {
      const source = resolve(workingDir, 'app/r/[slug]', file);
      expect(indexedFiles).toContain(source);
      expect(
        readStory(source).indexInputs.map(story => story.exportName)
      ).toEqual(exports);
    }
  });

  it('uses the bounded production-token stylesheet only for live certification', () => {
    expect(storybookStyleAliasesForEnvironment(false)).toEqual([]);
    expect(storybookStyleAliasesForEnvironment(true)).toEqual([
      {
        find: '../app/globals.css',
        replacement: expect.stringMatching(/\.storybook\/live-cert\.css$/),
      },
    ]);
  });

  it('uses the Next.js Vite framework for the catalog and live certification', () => {
    const framework = {
      name: '@storybook/nextjs-vite',
      options: { builder: { viteConfigPath: undefined } },
    };
    expect(storybookFrameworkForEnvironment(false)).toEqual(framework);
    expect(storybookFrameworkForEnvironment(true)).toEqual(framework);
  });

  it('resolves the bare package import to the script-free mock', async () => {
    const viteFinal = storybookConfig.viteFinal;
    expect(viteFinal).toBeTypeOf('function');
    if (!viteFinal) {
      throw new Error('Storybook must define viteFinal');
    }

    type ViteFinal = NonNullable<typeof viteFinal>;
    const storybookViteConfig = await viteFinal(
      {
        resolve: {
          alias: [{ find: 'existing-alias', replacement: '/existing' }],
        },
      } as Parameters<ViteFinal>[0],
      {} as Parameters<ViteFinal>[1]
    );
    const aliases = storybookViteConfig.resolve?.alias;

    expect(Array.isArray(aliases)).toBe(true);
    if (!Array.isArray(aliases)) {
      throw new Error('Storybook aliases must be normalized to an array');
    }

    const themeAliasIndex = aliases.findIndex(
      alias => typeof alias.find === 'string' && alias.find === 'next-themes'
    );
    const projectAliasIndex = aliases.findIndex(
      alias => typeof alias.find === 'string' && alias.find === '@'
    );
    const themeAlias = aliases[themeAliasIndex];

    expect(themeAliasIndex).toBeGreaterThanOrEqual(0);
    expect(projectAliasIndex).toBeGreaterThan(themeAliasIndex);
    expect(themeAlias?.replacement).toMatch(
      /\.storybook\/next-themes-mock\.tsx$/
    );

    const stringAliases = aliases.filter(
      alias => typeof alias.find === 'string'
    );
    const resolverScript = `
      import { resolveConfig } from 'vite';
      const aliases = JSON.parse(process.env.STORYBOOK_ALIASES);
      const config = await resolveConfig(
        { configFile: false, resolve: { alias: aliases } },
        'serve'
      );
      const resolved = await config.createResolver()(
        'next-themes',
        ${JSON.stringify(fileURLToPath(import.meta.url))}
      );
      process.stdout.write(resolved ?? '');
    `;
    const resolvedThemeProvider = execFileSync(
      process.execPath,
      ['--input-type=module', '--eval', resolverScript],
      {
        cwd: process.cwd(),
        encoding: 'utf8',
        env: {
          ...process.env,
          STORYBOOK_ALIASES: JSON.stringify(stringAliases),
        },
      }
    );

    expect(resolvedThemeProvider).toBe(themeAlias?.replacement);
    expect(resolvedThemeProvider).not.toMatch(/node_modules\/next-themes\//);
  });
});
