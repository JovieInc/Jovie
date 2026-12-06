// ci-lane: script-contract-vitest
import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';
import { PROBE_PARENT } from '../biome-repo-probe.mjs';

const REPO_ROOT = resolve(import.meta.dirname, '../../..');
// Call the workspace Biome binary directly: `pnpm exec` adds ~0.8s of pnpm
// startup per call, which pushed this suite past Vitest's 5s budget under
// ci-fast CPU contention.
const BIOME_BIN = resolve(REPO_ROOT, 'node_modules/.bin/biome');
const BIOME_CONFIG = readFileSync(resolve(REPO_ROOT, 'biome.json'), 'utf8');
const FORMER_WHOLE_FILE_EXEMPTIONS = [
  'LoadingSpinner.tsx',
  'LogoLoader.tsx',
  'StatusBadge.tsx',
  'ProfileSkeleton.tsx',
  'EmptyState.tsx',
  'StarterEmptyState.tsx',
  'ProfileForm.tsx',
  'OnboardingHandleStep.tsx',
  'ComboboxDropdown.tsx',
  'SmartHandleInput.tsx',
  'CopyToClipboardButton.tsx',
  'UniversalLinkInputUrlMode.tsx',
  'OptimisticProgress.tsx',
  'ProgressIndicator.tsx',
  'TipSelector.tsx',
  'DashboardOverviewToolbar.tsx',
  'ProfileLinkCategorySelector.tsx',
  'KanbanBoard.tsx',
  'TableCheckboxCell.tsx',
  'AudienceCreatedAtCell.tsx',
  'AudienceLastSeenCell.tsx',
  'AudienceRowSelectionCell.tsx',
  'CreatorProfileTableRow.tsx',
  'WaitlistSocialStep.tsx',
  'WaitlistSpotifySearch.tsx',
  'UniversalLinkInputArtistSearchMode.tsx',
  'UniversalLinkInput.tsx',
  'ComboboxOptionItem.tsx',
  'ReleasesEmptyState.tsx',
  'AvatarUploadable.tsx',
  'PlatformPill.tsx',
  'YouTubeCrossCategoryPrompt.tsx',
  '*TableUnified.tsx',
  '*ProfilesUnified.tsx',
];

const PRODUCTION_A11Y_PATHS = [
  'apps/web/components/organisms/table/atoms/AudienceRowSelectionCell.tsx',
  'apps/web/components/organisms/table/atoms/TableCheckboxCell.tsx',
  'apps/web/components/features/admin/CreatorProfileTableRow.tsx',
  'apps/web/components/features/admin/table/organisms/KanbanBoard.tsx',
];

const GREEN_FIXTURE_PATHS = [
  'apps/web/components/organisms/table/atoms/fixtures/button-click.a11y-green.tsx',
  'apps/web/components/features/admin/table/organisms/fixtures/drop-zone.a11y-green.tsx',
];

const RED_FIXTURE_PATHS = [
  'apps/web/components/organisms/table/atoms/fixtures/static-click.a11y-red.tsx',
  'apps/web/components/features/admin/fixtures/static-click.a11y-red.tsx',
  'apps/web/components/features/admin/table/organisms/fixtures/static-click.a11y-red.tsx',
];

const REMAINING_GLOB_A11Y_INCLUDES = [
  '**/*.test.ts',
  '**/*.test.tsx',
  '**/*.spec.ts',
  '**/*.spec.tsx',
  '**/*.stories.tsx',
  '**/tests/**',
  '**/.storybook/**',
  '**/scripts/**',
];

function runBiome(paths, cwd = REPO_ROOT) {
  return spawnSync(BIOME_BIN, ['check', '--reporter=json', ...paths], {
    cwd,
    encoding: 'utf8',
  });
}

function parseBiomeReport(result) {
  const raw = `${result.stdout ?? ''}`;
  const start = raw.indexOf('{');
  expect(start).toBeGreaterThan(-1);
  return JSON.parse(raw.slice(start));
}

function a11yCategoriesByPath(report) {
  const byPath = new Map();
  for (const item of report.diagnostics ?? []) {
    const path = item.location?.path;
    byPath.set(path, [...(byPath.get(path) ?? []), item.category]);
  }
  return byPath;
}

describe('Biome a11y exemption scope', () => {
  it('inventories remaining glob a11y offs and forbids production file-level offs', () => {
    expect(BIOME_CONFIG).not.toContain('"useSemanticElements": "off"');
    expect(BIOME_CONFIG).not.toContain('"useFocusableInteractive": "off"');
    expect(BIOME_CONFIG).not.toContain('"useAriaPropsSupportedByRole": "off"');
    expect(BIOME_CONFIG).not.toContain('"noStaticElementInteractions": "off"');
    expect(BIOME_CONFIG).toContain('"!**/*.a11y-red.tsx"');

    for (const name of FORMER_WHOLE_FILE_EXEMPTIONS) {
      expect(BIOME_CONFIG).not.toContain(`**/${name}`);
      expect(BIOME_CONFIG).not.toContain(`/${name}"`);
    }

    const config = JSON.parse(BIOME_CONFIG);
    const a11yOverrides = (config.overrides ?? []).filter(
      override => override.linter?.rules?.a11y
    );
    expect(a11yOverrides).toHaveLength(1);
    expect(a11yOverrides[0].includes).toEqual(REMAINING_GLOB_A11Y_INCLUDES);
    expect(a11yOverrides[0].linter.rules.a11y).toEqual({
      noNoninteractiveElementInteractions: 'off',
      useAltText: 'off',
    });
  });

  it('keeps the former whole-file production components green via targeted ignores', () => {
    const result = runBiome(PRODUCTION_A11Y_PATHS);
    expect(result.status, result.stderr || result.stdout).toBe(0);
    for (const rel of PRODUCTION_A11Y_PATHS) {
      const source = readFileSync(resolve(REPO_ROOT, rel), 'utf8');
      expect(source).toMatch(/biome-ignore lint\/a11y\//);
    }
  });

  it('keeps legitimate neighboring green fixtures passing', () => {
    const result = runBiome(GREEN_FIXTURE_PATHS);
    expect(result.status, result.stderr || result.stdout).toBe(0);
  });

  it('fails committed deliberate-red siblings when biome actually sees them', () => {
    // Keep Biome probes inside the repo but outside the web source roots.
    // The nested project preserves the original path-sensitive rules.
    const probeParent = resolve(REPO_ROOT, PROBE_PARENT);
    mkdirSync(probeParent, { recursive: true });
    const probeRoot = mkdtempSync(resolve(probeParent, 'a11y-'));
    const probes = RED_FIXTURE_PATHS.map(rel =>
      rel.replace(/\.a11y-red\.tsx$/, '.probe.tsx')
    );
    try {
      for (const rel of ['biome.json', '.gitignore', 'apps/web/.gitignore']) {
        const target = resolve(probeRoot, rel);
        mkdirSync(dirname(target), { recursive: true });
        copyFileSync(resolve(REPO_ROOT, rel), target);
      }
      for (const [index, rel] of RED_FIXTURE_PATHS.entries()) {
        const source = readFileSync(resolve(REPO_ROOT, rel), 'utf8');
        expect(source).toContain('data-deliberate-red');
        const target = resolve(probeRoot, probes[index]);
        mkdirSync(dirname(target), { recursive: true });
        writeFileSync(target, source);
      }
      // One Biome process for every probe; each file must still fail on its own.
      const byPath = a11yCategoriesByPath(
        parseBiomeReport(runBiome(probes, probeRoot))
      );
      for (const rel of probes) {
        expect((byPath.get(rel) ?? []).join('\n'), rel).toMatch(
          /lint\/a11y\/(noStaticElementInteractions|noNoninteractiveElementInteractions|useKeyWithClickEvents)/
        );
      }
    } finally {
      rmSync(probeRoot, { recursive: true, force: true });
    }
  });
});
