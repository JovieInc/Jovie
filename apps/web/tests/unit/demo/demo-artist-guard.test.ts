/**
 * Guard for the one demo artist (JOV-17950).
 *
 * - Every demo image is a real cover: at least 256px on each side, never a
 *   stretched 64px gradient square.
 * - No fixture a person sees carries a test name ("Screen Cert Fixture",
 *   "E2E Chat Smoke", "Fixture Artist", "Browse Ready User", "Your Name") or
 *   a real star ("Calvin Harris").
 * - Signed-in fixtures show Ivo Lindqvist; the public version shows
 *   "Example artist" with no verified badge, follower count or popularity.
 */
import { readdirSync, readFileSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import sharp from 'sharp';
import { describe, expect, it } from 'vitest';
import { DEMO_EARNINGS_RESPONSE } from '@/components/features/demo/demo-surface-fixtures';
import { DEMO_RELEASE_VIEW_MODELS } from '@/components/features/demo/mock-release-data';
import { HOMEPAGE_TEMPLATE_PROFILE_ARTIST } from '@/components/features/home/homepage-profile-preview-fixture';
import {
  buildDemoArtistShows,
  DEMO_ARTIST_LEAD_COVER_SRC,
  DEMO_ARTIST_NAME,
  PUBLIC_DEMO_ARTIST_NAME,
} from '@/lib/demo-artist';
import {
  INTERNAL_DJ_DEMO_PERSONA,
  toPublicDemoPersona,
} from '@/lib/demo-personas';

const webRoot = resolve(dirname(fileURLToPath(import.meta.url)), '../../..');

const DEMO_IMAGE_DIRS = ['public/images/demo', 'public/img/demo-artists'];
const MIN_DEMO_IMAGE_PX = 256;

/** Fixtures whose names reach a screen, a PR picture or a judge. */
const VISIBLE_FIXTURE_FILES = [
  'lib/demo-artist.ts',
  'lib/demo-personas.ts',
  'components/features/demo/mock-release-data.ts',
  'components/features/demo/mock-dashboard-data.ts',
  'components/features/demo/demo-surface-fixtures.ts',
  'components/features/demo/DemoPublicProfileSurface.tsx',
  'components/features/demo/DemoReleaseLandingSurface.tsx',
  'components/features/home/homepage-profile-preview-fixture.ts',
  'app/[username]/page.tsx',
  'app/[username]/[slug]/_lib/screen-cert-fixture.ts',
  'app/app/(shell)/links/_lib/screen-cert-fixture.ts',
  'app/app/(shell)/dashboard/tasks/_lib/screen-cert-fixture.ts',
  'app/app/(shell)/dashboard/actions/dashboard-data.ts',
  'app/app/(shell)/chat/ChatPageClient.tsx',
  'lib/screen-cert/LibraryCatalogRenderFixture.tsx',
  'lib/screen-cert/LibraryWorkRenderFixture.tsx',
  'lib/auth/dev-test-auth.server.ts',
  'lib/auth/dev-test-auth-persona-profiles.ts',
  'tests/helpers/dev-test-auth-personas.ts',
  'tests/product-screenshots/seed.ts',
  'scripts/seed-demo-account.ts',
] as const;

const TEST_NAMES = [
  /Screen Cert Fixture/u,
  /Screen Cert Artist/u,
  /E2E Chat Smoke/u,
  /Fixture Artist/u,
  /Browse Ready User/u,
  /'Your Name'/u,
  /Calvin\s+Harris/iu,
  /calvinharris/iu,
] as const;

/**
 * Files allowed to keep a test name, with today's count. Ratchet down only.
 * Empty: every visible fixture is clean.
 */
const TEST_NAME_BASELINE: Readonly<Record<string, number>> = {};

const FOUNDER_COLLISIONS = [
  /\bBlessings\b/u,
  /\bClementine\s+Douglas\b/u,
  /\bTim\s+White\b/u,
] as const;

function walk(dir: string, acc: string[] = []): string[] {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const path = join(dir, entry.name);
    if (entry.isDirectory()) walk(path, acc);
    else acc.push(path);
  }
  return acc;
}

function stripComments(source: string): string {
  return source
    .replace(/\/\*[\s\S]*?\*\//g, '')
    .replace(/(^|[^:])\/\/.*$/gm, '$1');
}

describe('demo artist guard', () => {
  it('ships every demo image at 256px or more on each side', async () => {
    const images = DEMO_IMAGE_DIRS.flatMap(dir =>
      walk(join(webRoot, dir))
    ).filter(path => /\.(png|jpe?g|webp)$/iu.test(path));
    expect(images.length).toBeGreaterThan(0);

    const small: string[] = [];
    for (const path of images) {
      const { width = 0, height = 0 } = await sharp(path).metadata();
      if (width < MIN_DEMO_IMAGE_PX || height < MIN_DEMO_IMAGE_PX) {
        small.push(`${relative(webRoot, path)} (${width}x${height})`);
      }
    }
    expect(small).toEqual([]);
  });

  it('keeps test names and real stars out of visible fixtures', () => {
    const counts: Record<string, number> = {};
    for (const rel of VISIBLE_FIXTURE_FILES) {
      const code = stripComments(readFileSync(join(webRoot, rel), 'utf8'));
      const hits = TEST_NAMES.reduce(
        (total, pattern) =>
          total +
          (code.match(new RegExp(pattern.source, `${pattern.flags}g`))
            ?.length ?? 0),
        0
      );
      if (hits > 0) counts[rel] = hits;
    }
    for (const [rel, count] of Object.entries(counts)) {
      expect(count, rel).toBeLessThanOrEqual(TEST_NAME_BASELINE[rel] ?? 0);
    }
  });

  it('shows Ivo Lindqvist, full, on signed-in fixtures', () => {
    const persona = INTERNAL_DJ_DEMO_PERSONA;
    expect(persona.id).toBe('internal-dj');
    expect(persona.profile.handle).toBe('calvin-demo');
    expect(persona.profile.displayName).toBe(DEMO_ARTIST_NAME);

    const releases = persona.releases;
    expect(releases.length).toBeGreaterThanOrEqual(12);
    const types = new Set(releases.map(release => release.releaseType));
    for (const type of ['single', 'ep', 'music_video'] as const) {
      expect(types.has(type), type).toBe(true);
    }
    expect(releases.some(release => /remix/iu.test(release.title))).toBe(true);
    const states = new Set(releases.map(release => release.status));
    for (const state of ['released', 'scheduled', 'draft'] as const) {
      expect(states.has(state), state).toBe(true);
    }
    expect(releases.some(release => release.attention)).toBe(true);
    expect(releases.every(release => release.credits?.length)).toBe(true);

    const lead = releases[0];
    expect(lead?.artworkUrl).toBe(DEMO_ARTIST_LEAD_COVER_SRC);
    expect(lead?.artworkUrl).not.toMatch(/low-sun/u);
    expect(releases.at(-1)?.title).toBe('Low Sun');

    const services = new Set(
      releases.flatMap(release => Object.keys(release.providerUrls))
    );
    expect(services.size).toBeGreaterThanOrEqual(6);

    expect(DEMO_RELEASE_VIEW_MODELS[0]?.artistNames).toEqual([
      DEMO_ARTIST_NAME,
    ]);
    expect(
      new Set(DEMO_RELEASE_VIEW_MODELS.map(release => release.status)).size
    ).toBe(3);
  });

  it('counts four coming shows from today', () => {
    const now = Date.parse('2026-12-23T12:00:00.000Z');
    const shows = buildDemoArtistShows(now);
    expect(shows).toHaveLength(4);
    for (const show of shows) {
      expect(Date.parse(show.startDate)).toBeGreaterThan(now);
    }
    for (const show of INTERNAL_DJ_DEMO_PERSONA.tourDates) {
      expect(Date.parse(show.startDate)).toBeGreaterThan(Date.now());
    }
  });

  it('shows the public version as "Example artist" with no claims', () => {
    const publicPersona = toPublicDemoPersona(INTERNAL_DJ_DEMO_PERSONA);
    expect(publicPersona.profile.displayName).toBe(PUBLIC_DEMO_ARTIST_NAME);
    expect(publicPersona.profile.spotifyFollowers).toBeNull();
    expect(publicPersona.profile.spotifyPopularity).toBeNull();
    expect(publicPersona.releases.some(r => r.status === 'draft')).toBe(false);
    expect(publicPersona.releases.length).toBeGreaterThanOrEqual(12);
    expect(JSON.stringify(publicPersona)).not.toContain(DEMO_ARTIST_NAME);

    expect(HOMEPAGE_TEMPLATE_PROFILE_ARTIST.name).toBe(PUBLIC_DEMO_ARTIST_NAME);
    expect(HOMEPAGE_TEMPLATE_PROFILE_ARTIST.is_verified).toBe(false);
  });

  it('keeps the demo artist free of founder-name collisions', () => {
    const serialized = JSON.stringify(INTERNAL_DJ_DEMO_PERSONA);
    for (const pattern of FOUNDER_COLLISIONS) {
      expect(serialized).not.toMatch(pattern);
    }
  });

  it('uses reserved domains for demo earnings contacts', () => {
    for (const tipper of DEMO_EARNINGS_RESPONSE.tippers) {
      if (tipper.contactEmail !== null) {
        expect(tipper.contactEmail.endsWith('@example.com')).toBe(true);
      }
    }
  });
});
