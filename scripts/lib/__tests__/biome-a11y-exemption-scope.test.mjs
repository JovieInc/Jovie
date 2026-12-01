import { spawnSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  symlinkSync,
} from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

const REPO_ROOT = resolve(import.meta.dirname, '../../..');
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

// Call the workspace Biome binary directly: `pnpm exec` adds ~0.8s of pnpm
// startup per call, which pushed this suite past Vitest's 5s budget under
// ci-fast CPU contention.
function runBiome(paths, root = REPO_ROOT, env = process.env) {
  return spawnSync(
    resolve(root, 'node_modules/.bin/biome'),
    ['check', '--reporter=json', ...paths],
    { cwd: root, env, encoding: 'utf8' }
  );
}

function runIsolatedRedProbes() {
  const root = mkdtempSync(resolve(tmpdir(), 'jovie-a11y-probes-'));
  const probes = RED_FIXTURE_PATHS.map(rel =>
    rel.replace(/\.a11y-red\.tsx$/, '.probe.tsx')
  );
  try {
    const configs = new Set(['biome.json', '.gitignore']);
    for (const rel of RED_FIXTURE_PATHS) {
      for (let dir = dirname(rel); dir !== '.'; dir = dirname(dir)) {
        for (const name of ['biome.json', 'biome.jsonc', '.gitignore']) {
          const config = `${dir}/${name}`;
          if (existsSync(resolve(REPO_ROOT, config))) configs.add(config);
        }
      }
    }
    for (const rel of configs) {
      const target = resolve(root, rel);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(resolve(REPO_ROOT, rel), target);
      expect(readFileSync(target)).toEqual(
        readFileSync(resolve(REPO_ROOT, rel))
      );
    }
    symlinkSync(
      resolve(REPO_ROOT, 'node_modules'),
      resolve(root, 'node_modules'),
      'dir'
    );
    const env = Object.fromEntries(
      Object.entries(process.env).filter(([key]) => !key.startsWith('GIT_'))
    );
    const initialized = spawnSync('git', ['init', '--quiet'], {
      cwd: root,
      env,
      encoding: 'utf8',
    });
    expect(initialized.status, initialized.stderr).toBe(0);
    for (const [index, rel] of RED_FIXTURE_PATHS.entries()) {
      const source = resolve(REPO_ROOT, rel);
      expect(readFileSync(source, 'utf8')).toContain('data-deliberate-red');
      const target = resolve(root, probes[index]);
      mkdirSync(dirname(target), { recursive: true });
      copyFileSync(source, target);
      expect(existsSync(resolve(REPO_ROOT, probes[index]))).toBe(false);
    }
    return { probes, result: runBiome(probes, root, env) };
  } finally {
    rmSync(root, { recursive: true, force: true });
  }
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

  it('fails committed deliberate-red siblings without mutating the production tree', () => {
    // Preserve production-relative paths and config in a fixture-owned Git root.
    // Shared source readers must never discover a probe that cleanup can delete.
    const { probes, result } = runIsolatedRedProbes();
    expect(result.status, result.stderr || result.stdout).toBe(1);
    const byPath = a11yCategoriesByPath(parseBiomeReport(result));
    for (const rel of probes) {
      expect((byPath.get(rel) ?? []).join('\n'), rel).toMatch(
        /lint\/a11y\/(noStaticElementInteractions|noNoninteractiveElementInteractions|useKeyWithClickEvents)/
      );
      expect(existsSync(resolve(REPO_ROOT, rel))).toBe(false);
    }
  });
});
