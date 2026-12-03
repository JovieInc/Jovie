/**
 * WCAG AA text contrast guard (dark mode).
 *
 * `--color-text-quaternary-token` (dark #62666d) measures 2.7-3.6:1 on the dark
 * surfaces, so it is decoration only (backgrounds, borders, dividers, rings,
 * dots, fills). Readable text must use `text-tertiary-token` (>= 4.78:1).
 *
 * Part 1 fails when quaternary is used as text. Part 2 parses
 * styles/design-system.css (read-only) and asserts the dark primary,
 * secondary and tertiary text tokens reach 4.5:1 on every dark surface.
 */
import { execFileSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { contrastRatio } from '@/lib/utils/color';

const WEB_ROOT = join(
  dirname(fileURLToPath(import.meta.url)),
  '..',
  '..',
  '..'
);
const REPO_ROOT = join(WEB_ROOT, '..', '..');

/**
 * Files allowed to keep quaternary text. Keep this small.
 * - features/profile/** is locked by another lane; remove entries as that
 *   lane migrates them.
 */
const ALLOWLIST: readonly { path: RegExp; reason: string }[] = [
  {
    path: /^apps\/web\/components\/features\/profile\//,
    reason: 'locked by the profile lane; migrate when the lock is released',
  },
  // Pre-existing shadcn/no-restyle whole-file lint errors block touching these
  // files in a pre-commit (the baseline is shrink-only). Migrate them in the
  // same change that clears their restyle violations.
  {
    path: /^apps\/web\/components\/molecules\/drawer\/DrawerFormGridRow\.tsx$/,
    reason: 'shadcn/no-restyle whole-file lint blocks edits',
  },
  {
    path: /^apps\/web\/components\/organisms\/PersistentAudioBar\.tsx$/,
    reason: 'shadcn/no-restyle whole-file lint blocks edits',
  },
  {
    path: /^apps\/web\/components\/organisms\/release-sidebar\/(ReleaseMetadata|TrackSidebar)\.tsx$/,
    reason: 'shadcn/no-restyle whole-file lint blocks edits',
  },
];

/** Pending sibling PR B (size cap): remove these entries once B lands. */
const PENDING_SIBLING_PR_B: readonly string[] = [
  'apps/web/app/(marketing)/renders/page.tsx',
  'apps/web/app/exp/shell-v1/ShellV1ExperimentClient.tsx',
  'apps/web/app/exp/right-rail-shotgun/page.tsx',
  'apps/web/app/investor-portal/_components/MemoContent.tsx',
  'apps/web/components/features/admin/certifications/CertificationDetailRail.tsx',
  'apps/web/components/features/admin/certifications/CertificationGlyphs.tsx',
  'apps/web/components/features/admin/certifications/CertificationWalkthrough.tsx',
  'apps/web/components/features/admin/certifications/OvieCertificationsWorkspace.tsx',
  'apps/web/components/features/admin/lists/CreatorSourcingRow.tsx',
  'apps/web/components/features/admin/lists/StarRating.tsx',
  'apps/web/components/features/admin/lists/TriageDeck.tsx',
  'apps/web/components/features/admin/outbound/OutboundWorkspace.tsx',
  'apps/web/components/features/auth/atoms/AuthFooterLink.tsx',
  'apps/web/components/features/dashboard/atoms/LinkPill.tsx',
  'apps/web/components/features/dashboard/molecules/DspMatchCard.tsx',
  'apps/web/components/features/dashboard/organisms/AnalyticsRankedList.tsx',
  'apps/web/components/features/dashboard/organisms/DashboardHeader.tsx',
  'apps/web/components/features/dashboard/organisms/dashboard-audience-table/utils/column-renderers.tsx',
  'apps/web/components/features/dashboard/organisms/dsp-presence/DspPresenceSummary.tsx',
  'apps/web/components/features/dashboard/organisms/release-provider-matrix/shell-releases/ShellReleaseRow.tsx',
  'apps/web/components/features/dashboard/organisms/releases/cells/ReleaseCell.tsx',
  'apps/web/components/features/dashboard/tokens/mobile-tokens.ts',
  'apps/web/components/features/dashboard/youtube/YouTubeChannelPilotPanel.tsx',
  'apps/web/components/features/demo/DemoReleasesPanel.tsx',
  'apps/web/components/features/demo/DemoShell.tsx',
  'apps/web/components/features/dev/DevToolbar.tsx',
  'apps/web/components/features/dev/DevToolbarRows.tsx',
  'apps/web/components/features/feedback/ErrorDetails.tsx',
  'apps/web/components/features/library-asset-share/LibraryAssetShareSurface.tsx',
  'apps/web/components/features/library/LibraryFilesPanel.tsx',
  'apps/web/components/features/library/library-catalog-columns.tsx',
  'apps/web/components/features/onboarding/OnboardingToolField.stories.tsx',
  'apps/web/components/features/opportunity-inbox/OpportunityCardStack.tsx',
  'apps/web/components/features/opportunity-inbox/OpportunityInboxSocialReplyCard.tsx',
  'apps/web/components/features/opportunity-inbox/OpportunityInboxTourDateRow.tsx',
  'apps/web/components/features/opportunity-inbox/OpportunityInboxYoutubeThumbnailCard.tsx',
  'apps/web/components/features/release/AudioWaveformEditor.tsx',
  'apps/web/components/organisms/BlogPostPage.tsx',
  'apps/web/components/organisms/CmdKMainPlaneSearchInput.tsx',
  'apps/web/components/organisms/CmdKPalette.tsx',
  'apps/web/components/organisms/SharedCommandPalette.tsx',
  'apps/web/components/organisms/opportunity-card/OpportunityRow.tsx',
  'apps/web/components/organisms/release-sidebar/ReleaseCreditsSection.tsx',
  'apps/web/components/organisms/release-sidebar/ReleaseFields.tsx',
  'apps/web/components/organisms/release-sidebar/ReleaseSidebarSections.tsx',
  'apps/web/components/organisms/release-sidebar/ReleaseTrackList.tsx',
  'apps/web/components/organisms/table/atoms/AudienceLastActionCell.tsx',
  'apps/web/components/organisms/table/atoms/AudienceMobileCard.tsx',
  'apps/web/components/organisms/table/atoms/AudienceUserCell.tsx',
  'apps/web/components/organisms/table/molecules/TableColumnCompacts.tsx',
];

/**
 * pending follow-up (ship-gate test): these tests are over the 500-line
 * size ratchet, so the ship gate's required assertion cannot be added
 * without growing them. Migrate alongside a split of the test file.
 */
const PENDING_FOLLOW_UP: readonly string[] = [
  // not migrated in sibling PR B (ship-gate test / missing test / lint):
  'apps/web/components/features/admin/certifications/CertificationGlyphs.tsx',
  'apps/web/components/features/admin/certifications/OvieCertificationsWorkspace.tsx',
  'apps/web/components/features/admin/lists/CreatorSourcingRow.tsx',
  'apps/web/components/features/admin/lists/TriageDeck.tsx',
  'apps/web/components/features/library-asset-share/LibraryAssetShareSurface.tsx',
  'apps/web/components/organisms/CmdKPalette.tsx',
  'apps/web/components/organisms/release-sidebar/ReleaseSidebarSections.tsx',
  'apps/web/components/features/dev/DevToolbar.tsx',
  'apps/web/components/features/opportunity-inbox/OpportunityInboxSocialReplyCard.tsx',
  'apps/web/components/shell/HeaderSearchSurface.tsx',
  'apps/web/components/shell/SidebarThreadsSection.tsx',
  'apps/web/components/jovie/components/ChatInput.tsx',
  // FS-006 (hover-only affordance) fires on the touched lines of this exp page.
  'apps/web/app/exp/library-v1/page.tsx',
  // ship gate: missing-story / missing-test on the component itself.
  'apps/web/components/shell/InlineEditRow.tsx',
  'apps/web/components/shell/JovieOverlay.tsx',
  // certified-surface census evidence / route metadata review needed (pricing, changelog).
  'apps/web/components/marketing/artist-profile/ArtistProfileLandingPage.css',
  'apps/web/app/(marketing)/changelog/[version]/page.tsx',
];

const TEXT_CLASS = /(?<![\w-])text-quaternary-token/;
const TEXT_ARBITRARY = /text-\(--color-text-quaternary-token\)/;
const CSS_TEXT_COLOR =
  /(?:^|[;{\s])color:\s*var\(--(?:color-text-quaternary-token|linear-text-quaternary)\)/;

function listSourceFiles(): string[] {
  const out = execFileSync(
    'git',
    ['ls-files', '--', 'apps/web', 'packages', ':!:**/node_modules/**'],
    { cwd: REPO_ROOT, encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 }
  );
  return out
    .split('\n')
    .filter(f => /\.(tsx?|css)$/.test(f))
    .filter(f => f !== 'apps/web/styles/design-system.css')
    .filter(f => !/(^|\/)tests?\//.test(f) && !/\.test\.[tj]sx?$/.test(f))
    .filter(f => !/\.(stories|d)\.tsx?$/.test(f));
}

describe('quaternary token is decoration only', () => {
  it('is never used as text colour', () => {
    const offenders: string[] = [];
    for (const file of listSourceFiles()) {
      if (ALLOWLIST.some(a => a.path.test(file))) continue;
      if (PENDING_FOLLOW_UP.includes(file)) continue;
      if (PENDING_SIBLING_PR_B.includes(file)) continue; // pending sibling PR B (size cap)
      const lines = readFileSync(join(REPO_ROOT, file), 'utf8').split('\n');
      const isCss = file.endsWith('.css');
      lines.forEach((line, i) => {
        if (
          TEXT_CLASS.test(line) ||
          TEXT_ARBITRARY.test(line) ||
          (isCss && CSS_TEXT_COLOR.test(line))
        ) {
          offenders.push(`${file}:${i + 1}  ${line.trim().slice(0, 100)}`);
        }
      });
    }
    expect(
      offenders,
      `Quaternary text fails WCAG AA (2.7-3.6:1 on dark). Use text-tertiary-token ` +
        `(or var(--color-text-tertiary-token)) for text; keep quaternary for ` +
        `backgrounds, borders, dividers and rings.\n${offenders.join('\n')}`
    ).toEqual([]);
  });
});

// ---- Dark text token contrast, read from design-system.css ----------------

function parseRules(css: string): { selector: string; body: string }[] {
  const src = css.replace(/\/\*[\s\S]*?\*\//g, '');
  const rules: { selector: string; body: string }[] = [];
  let depth = 0;
  let start = 0;
  let selector = '';
  for (let i = 0; i < src.length; i++) {
    const ch = src[i];
    if (ch === '{') {
      if (depth === 0) {
        selector = src.slice(start, i).trim();
        start = i + 1;
      }
      depth++;
    } else if (ch === '}') {
      depth--;
      if (depth === 0) {
        rules.push({ selector, body: src.slice(start, i) });
        start = i + 1;
      }
    }
  }
  return rules;
}

function declarations(body: string): Map<string, string> {
  const map = new Map<string, string>();
  for (const m of body.matchAll(/(--[\w-]+)\s*:\s*([^;]+);/g)) {
    map.set(m[1], m[2].trim());
  }
  return map;
}

function resolve(
  name: string,
  decls: Map<string, string>,
  depth = 0
): string | null {
  const value = decls.get(name);
  if (!value || depth > 8) return null;
  if (/^#[0-9a-f]{6}$/i.test(value)) return value;
  const ref = /^var\((--[\w-]+)\)$/.exec(value);
  return ref ? resolve(ref[1], decls, depth + 1) : null;
}

const DARK_BLOCKS = [
  '.profile-viewport',
  ':root.dark',
  '.profile-intent-page',
  '.system-b-marketing.dark',
] as const;

const SURFACES = [
  '--noir-ion-canvas',
  '--noir-ion-shell',
  '--noir-ion-card',
  '--noir-ion-elevated',
  '--noir-ion-floating',
  '--color-bg-base',
  '--color-bg-surface-0',
  '--color-bg-surface-1',
  '--color-bg-surface-2',
  '--color-bg-surface-3',
] as const;

const TEXT_TOKENS = [
  '--color-text-primary-token',
  '--color-text-secondary-token',
  '--color-text-tertiary-token',
] as const;

describe('dark text tokens meet WCAG AA on dark surfaces', () => {
  const css = readFileSync(
    join(WEB_ROOT, 'styles', 'design-system.css'),
    'utf8'
  );
  const rules = parseRules(css);

  for (const selectorName of DARK_BLOCKS) {
    it(`${selectorName}: primary/secondary/tertiary >= 4.5:1`, () => {
      const decls = new Map<string, string>();
      for (const rule of rules) {
        const selectors = rule.selector.split(',').map(s => s.trim());
        if (selectors.includes(selectorName)) {
          for (const [k, v] of declarations(rule.body)) decls.set(k, v);
        }
      }
      const surfaces: Array<[string, string]> = SURFACES.flatMap(s => {
        const bg = resolve(s, decls);
        return bg ? [[s, bg] as [string, string]] : [];
      });
      expect(
        surfaces.length,
        `${selectorName} surfaces found`
      ).toBeGreaterThanOrEqual(5);

      for (const token of TEXT_TOKENS) {
        const fg = resolve(token, decls);
        // Blocks without hex text tokens (oklch/var-only) are skipped.
        if (!fg) continue;
        for (const [surfaceName, bg] of surfaces) {
          expect(
            contrastRatio(fg, bg),
            `${relative(REPO_ROOT, join(WEB_ROOT, 'styles/design-system.css'))} ${selectorName} ${token} ${fg} on ${surfaceName} ${bg}`
          ).toBeGreaterThanOrEqual(4.5);
        }
      }
    });
  }

  it('resolves at least one hex text token overall', () => {
    const found = rules.some(
      r =>
        DARK_BLOCKS.some(b =>
          r.selector
            .split(',')
            .map(s => s.trim())
            .includes(b)
        ) &&
        resolve('--color-text-tertiary-token', declarations(r.body)) !== null
    );
    expect(found).toBe(true);
  });
});
