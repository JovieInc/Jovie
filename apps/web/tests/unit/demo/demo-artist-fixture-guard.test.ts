/**
 * Demo artist guard (JOV-17950).
 *
 * Every demo fixture renders one believable artist (Ivo Lindqvist) with real
 * covers. This fails when a demo image is too small to read as a cover, or a
 * fixture a person can see carries a test-harness name again.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import {
  DEMO_ARTIST_COVERS,
  DEMO_ARTIST_PUBLIC_RELEASES,
  INTERNAL_DJ_DEMO_PERSONA,
} from '@/lib/demo-personas';
import { RESERVED_USERNAMES } from '@/lib/validation/username-core';

const WEB_ROOT = process.cwd().endsWith('/apps/web')
  ? process.cwd()
  : join(process.cwd(), 'apps/web');

const MIN_DEMO_IMAGE_PX = 256;

const DEMO_IMAGE_DIRS = ['public/images/demo', 'public/img/demo-artists'];

/** Sources whose strings reach a demo, PR picture or product shot. */
const VISIBLE_FIXTURE_SOURCES = [
  'lib/demo-personas.ts',
  'components/features/demo/mock-release-data.ts',
  'components/features/demo/mock-dashboard-data.ts',
  'components/features/demo/demo-surface-fixtures.ts',
  'components/features/demo/demo-fixtures.ts',
  'components/features/demo/DemoPublicProfileSurface.tsx',
  'components/features/demo/DemoReleaseLandingSurface.tsx',
  'components/features/home/homepage-profile-preview-fixture.ts',
  'app/[username]/[slug]/_lib/screen-cert-fixture.ts',
  'app/app/(shell)/links/_lib/screen-cert-fixture.ts',
  'app/app/(shell)/dashboard/tasks/_lib/screen-cert-fixture.ts',
  'app/app/(shell)/chat/ChatPageClient.tsx',
  'app/app/(shell)/dashboard/actions/dashboard-data.ts',
  'lib/screen-cert/LibraryCatalogRenderFixture.tsx',
  'lib/screen-cert/LibraryWorkRenderFixture.tsx',
  'scripts/seed-demo-account.ts',
  'scripts/seed-helpers.ts',
  'tests/product-screenshots/seed.ts',
] as const;

/** Names that read as a test harness, a placeholder or a real star. */
const TEST_NAME_PATTERNS: readonly RegExp[] = [
  /Screen Cert Fixture/u,
  /Screen Cert Artist/u,
  /E2E Chat Smoke/u,
  /Fixture Artist/u,
  /Browse Ready User/u,
  /'Your Name'/u,
  /Calvin Harris/u,
  /\bTest Artist\b/u,
  /\bLorem ipsum\b/iu,
];

/**
 * Known matches that must stay, keyed by `file:pattern`. Start from today's
 * count; lower it as fixtures move to the demo artist, never raise it.
 */
const BASELINE: Readonly<Record<string, number>> = {
  "components/features/home/homepage-profile-preview-fixture.ts:'Your Name'": 1,
};

function listImages(dir: string): string[] {
  return readdirSync(dir, { withFileTypes: true }).flatMap(entry => {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) return listImages(path);
    return /\.(png|jpe?g|webp)$/iu.test(entry.name) ? [path] : [];
  });
}

describe('demo artist fixtures (JOV-17950)', () => {
  it(`keeps every demo image at least ${MIN_DEMO_IMAGE_PX}px on each side`, async () => {
    const images = DEMO_IMAGE_DIRS.flatMap(dir =>
      listImages(join(WEB_ROOT, dir))
    );
    expect(images.length).toBeGreaterThan(0);

    for (const image of images) {
      const { width = 0, height = 0 } = await sharp(image).metadata();
      expect(
        Math.min(width, height),
        `${relative(WEB_ROOT, image)} is ${width}x${height}`
      ).toBeGreaterThanOrEqual(MIN_DEMO_IMAGE_PX);
    }
  });

  it('keeps test-harness names out of visible fixtures', () => {
    const found: Record<string, number> = {};
    for (const source of VISIBLE_FIXTURE_SOURCES) {
      const text = readFileSync(join(WEB_ROOT, source), 'utf8');
      for (const pattern of TEST_NAME_PATTERNS) {
        const count = text.match(new RegExp(pattern, 'gu'))?.length ?? 0;
        if (count > 0) found[`${source}:${pattern.source}`] = count;
      }
    }

    for (const [key, count] of Object.entries(found)) {
      expect(count, `${key} matched ${count} time(s)`).toBeLessThanOrEqual(
        BASELINE[key] ?? 0
      );
    }
  });

  it('shows no address or account someone else could own (JOV-17950)', () => {
    const { profile, socialLinks } = INTERNAL_DJ_DEMO_PERSONA;
    expect(RESERVED_USERNAMES).toContain(profile.handle);
    expect(profile.venmoHandle).toBeNull();
    for (const { platform, url } of socialLinks) {
      if (platform === 'website') continue;
      expect(new URL(url).pathname, platform).toMatch(
        /^\/(?:(?:us\/)?search(?:\/.*)?)?$/u
      );
    }
  });

  it('keeps claimable demo handles out of every demo screen (JOV-17950)', () => {
    const dir = join(WEB_ROOT, 'components/features/demo');
    const sources = readdirSync(dir).filter(
      name => /\.tsx?$/u.test(name) && !name.includes('.test.')
    );
    expect(sources.length).toBeGreaterThan(0);
    for (const name of sources) {
      expect(readFileSync(join(dir, name), 'utf8'), name).not.toMatch(
        /soravale|ivo[._]?lindqvist/u
      );
    }
  });

  it('gives the demo artist a full catalog, mixed states and coming shows', () => {
    const { profile, releases, tourDates } = INTERNAL_DJ_DEMO_PERSONA;
    expect(profile.displayName).toBe('Ivo Lindqvist');
    expect(releases.length).toBeGreaterThanOrEqual(12);

    const states = new Set(releases.map(release => release.status));
    for (const state of ['released', 'scheduled', 'draft'] as const) {
      expect(states.has(state), state).toBe(true);
    }
    expect(releases.some(release => release.needsAttention)).toBe(true);

    const types = new Set(releases.map(release => release.releaseType));
    for (const type of ['single', 'ep', 'music_video'] as const) {
      expect(types.has(type), type).toBe(true);
    }
    expect(releases.some(release => /remix/iu.test(release.title))).toBe(true);

    const services = Math.max(
      ...releases.map(release => Object.keys(release.providerUrls).length)
    );
    expect(services).toBeGreaterThanOrEqual(6);
    expect(releases.some(release => release.credits?.length)).toBe(true);

    const today = new Date().toISOString().slice(0, 10);
    expect(tourDates).toHaveLength(4);
    for (const show of tourDates) {
      expect(show.startDate.slice(0, 10) > today, show.externalId).toBe(true);
    }
  });

  it('never leads with Low Sun', () => {
    expect(DEMO_ARTIST_PUBLIC_RELEASES[0]?.artworkUrl).not.toBe(
      DEMO_ARTIST_COVERS.lowSun
    );
    expect(INTERNAL_DJ_DEMO_PERSONA.releases[0]?.artworkUrl).not.toBe(
      DEMO_ARTIST_COVERS.lowSun
    );
    expect(INTERNAL_DJ_DEMO_PERSONA.releases.at(-1)?.artworkUrl).toBe(
      DEMO_ARTIST_COVERS.lowSun
    );
  });
});
