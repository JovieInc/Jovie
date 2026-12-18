// @queue-drift-baseline {"baseline":"apps/web/tests/unit/design-system/component-family.baseline.json","semantic":"unreviewed"}
import {
  existsSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { findNewEmptyStatePaths } from '../app/app-ia-static-guard';

/**
 * Duplicate-component-family guard (count ratchet).
 *
 * Counts component files per drift-prone family (`*Button`, `*Palette`,
 * `*EmptyState`, `*Shell`, status pills/glyphs, entity headers) under
 * apps/web/components. The count may only go
 * DOWN. Convergence collapses duplicate implementations onto one canonical
 * per family; this ratchet stops NEW one-off variants from landing while that
 * work is in flight.
 *
 * Seeded at the current count, so it never reds-out main and never blocks an
 * unrelated PR — it only triggers on a PR that ADDS a new family file. To add
 * a genuinely-distinct component, raise the family's baseline in the SAME PR
 * with a Linear ID in the description (the inverse of "lower it when you dedup").
 *
 * Blocking enforcement is active (WARN_ONLY=false): growth fails CI.
 * The count baseline and explicit EmptyState path allowlist preserve existing
 * debt while blocking new forks.
 *
 * Sibling of arbitrary-values-ratchet.test.ts / raw-button-ratchet.test.ts.
 */

const WARN_ONLY = false;

const __dirname = dirname(fileURLToPath(import.meta.url));
// tests/unit/design-system → apps/web
const WEB_ROOT = join(__dirname, '..', '..', '..');
const SCAN_DIR = join(WEB_ROOT, 'components');
const BASELINE_PATH = join(__dirname, 'component-family.baseline.json');

const FAMILIES = {
  button: /Button\.tsx$/,
  palette: /Palette\.tsx$/,
  emptyState: /EmptyState\.tsx$/,
  shell: /Shell\.tsx$/,
  // Status pills/badges/dots/glyphs: Pen has one status-pill owner (jAcP1);
  // `@jovie/ui` StatusGlyph is the canonical owner in code (D5, JOV-6841) and
  // the legacy forks migrate onto it in follow-ups — a NEW file here means
  // a new fork.
  status: /(?:Status(?:Pill|Badge|Dot)|Glyph)\.tsx$/,
  // Entity rail headers: JOV-6842 folded EntityHeaderCard, DrawerHeader,
  // AudienceMemberHeader, and ContactDetailHeader onto EntityHeader (Pen
  // odpZ8, D6). A NEW file matching this means a new fork of rail anatomy.
  entityHeader: /(?:Entity|Drawer|Member|Detail)Header(?:Card)?\.tsx$/,
} as const;
type Family = keyof typeof FAMILIES;

// Exclude tests, stories, and type/util siblings — count only component files.
const EXCLUDED = /\.(test|stories)\.tsx$/;

function walk(dir: string, out: string[]): void {
  if (!existsSync(dir)) return;
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry);
    const s = statSync(full);
    if (s.isDirectory()) {
      if (entry === 'node_modules' || entry === '.next') continue;
      walk(full, out);
    } else if (entry.endsWith('.tsx') && !EXCLUDED.test(entry)) {
      out.push(full);
    }
  }
}

function countFamilies(): Record<Family, number> {
  const files: string[] = [];
  walk(SCAN_DIR, files);
  const counts = {
    button: 0,
    palette: 0,
    emptyState: 0,
    shell: 0,
    status: 0,
    entityHeader: 0,
  };
  for (const name of files) {
    for (const family of Object.keys(FAMILIES) as Family[]) {
      if (FAMILIES[family].test(name)) counts[family] += 1;
    }
  }
  return counts;
}

describe('design-system component-family ratchet', () => {
  it('duplicate component families do not grow above the baseline', () => {
    const current = countFamilies();

    if (!existsSync(BASELINE_PATH)) {
      writeFileSync(
        BASELINE_PATH,
        `${JSON.stringify({ counts: current, note: 'Component files per drift-prone family in apps/web/components. Ratchet only goes down — lower when you dedup, raise with a Linear ID for a genuinely-distinct new component. Blocking enforcement is active (WARN_ONLY=false); new family growth fails CI.' }, null, 2)}\n`
      );
    }

    const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as {
      counts: Record<Family, number>;
    };

    const grown = (Object.keys(FAMILIES) as Family[]).filter(
      family => current[family] > baseline.counts[family]
    );

    if (grown.length > 0) {
      const detail = grown
        .map(f => `${f}: ${current[f]} (baseline ${baseline.counts[f]})`)
        .join(', ');
      const message =
        `New duplicate-family component file(s) detected — ${detail}. ` +
        'Reuse/extend the canonical component for that family instead of adding a variant. ' +
        'If genuinely distinct, raise the baseline in component-family.baseline.json in this PR with a Linear ID.';
      if (WARN_ONLY) {
        // Warn-mode: surface drift without blocking. Flip WARN_ONLY=false
        // after wave-1 dedup lands to make this a hard gate.
        console.warn(`[component-family ratchet — WARN] ${message}`);
      } else {
        expect.fail(message);
      }
    }

    // Sanity: baseline keys stay in sync with the family list.
    expect(Object.keys(baseline.counts).sort()).toEqual(
      Object.keys(FAMILIES).sort()
    );
  });
});

describe('bespoke EmptyState path guard', () => {
  const baseline = JSON.parse(readFileSync(BASELINE_PATH, 'utf8')) as {
    allowedEmptyStatePaths: string[];
  };
  const allowedPaths = new Set(baseline.allowedEmptyStatePaths);

  function getCurrentEmptyStatePaths(): string[] {
    const files: string[] = [];
    walk(SCAN_DIR, files);
    return files
      .map(file => relative(WEB_ROOT, file).replaceAll('\\', '/'))
      .filter(file => /EmptyState\.tsx$/.test(file))
      .sort();
  }

  it('allows the explicit current set and catches a bespoke fixture', () => {
    expect(
      findNewEmptyStatePaths(
        [...baseline.allowedEmptyStatePaths, 'components/foo/Compliant.tsx'],
        allowedPaths
      )
    ).toEqual([]);
    expect(
      findNewEmptyStatePaths(
        ['components/features/new/NewFeatureEmptyState.tsx'],
        allowedPaths
      )
    ).toEqual(['components/features/new/NewFeatureEmptyState.tsx']);
  });

  it('keeps the explicit exception set exact and blocks every new path', () => {
    const currentPaths = getCurrentEmptyStatePaths();

    expect(findNewEmptyStatePaths(currentPaths, allowedPaths)).toEqual([]);
    expect(currentPaths).toEqual([...allowedPaths].sort());
  });
});

describe('shared entity identity adapters', () => {
  // These modules compose identity, not arbitrary editorial/file content.
  // Keep size, header layout, metadata and actions free to vary.
  const adapters = [
    'components/features/profile/ProfileIdentityHeader.tsx',
    'components/features/dashboard/organisms/profile-contact-sidebar/ProfileContactSidebarSections.tsx',
    'components/jovie/components/EntityPreviewPane.tsx',
    'components/shell/EntityPopover.tsx',
  ];
  const hasLocalMedia = (source: string) =>
    /from ['"]next\/image['"]|<img\b|<ImageWithFallback\b|<DrawerMediaThumb\b/.test(
      source
    );

  it('rejects a route-local media fixture while allowing semantic layout variants', () => {
    expect(hasLocalMedia('<img src={person.photo} />')).toBe(true);
    expect(
      hasLocalMedia("<EntityHeaderThumbnail variant='person' size={44} />")
    ).toBe(false);
    expect(
      hasLocalMedia(
        "<EntityHeader layout='grid' thumbnail={<EntityHeaderThumbnail variant='artwork' />} />"
      )
    ).toBe(false);
  });

  it.each(adapters)(
    '%s delegates identity media to the canonical family',
    path => {
      const source = readFileSync(join(WEB_ROOT, path), 'utf8');
      expect(source).toContain('EntityHeaderThumbnail');
      expect(hasLocalMedia(source)).toBe(false);
    }
  );
});
