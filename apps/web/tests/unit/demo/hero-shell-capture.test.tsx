import {
  act,
  cleanup,
  render,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { NuqsTestingAdapter } from 'nuqs/adapters/testing';
import { afterEach, describe, expect, it, vi } from 'vitest';

const captureQuery = vi.hoisted(() => ({ value: '' }));

// Mock Clerk's useUser hook (pulled in transitively via DemoAuthShell → UnifiedSidebar → UserButton)
vi.mock('@clerk/nextjs', () => ({
  useUser: () => ({ isLoaded: true, user: null }),
  useClerk: () => ({ signOut: vi.fn() }),
  useAuth: () => ({ isSignedIn: false, userId: null }),
  useSession: () => ({ isLoaded: true, isSignedIn: false, session: null }),
  useSignIn: () => ({
    isLoaded: true,
    signIn: undefined,
    setActive: vi.fn(),
  }),
  ClerkProvider: ({ children }: { children: React.ReactNode }) => children,
}));

// Mock nuqs sort params hook (avoids deep next/navigation dependency via nuqs → useRouter)
vi.mock('@/lib/nuqs/hooks', () => ({
  useReleaseSortParams: () => [{ sort: 'release', direction: 'desc' }, vi.fn()],
  useAudienceSortParams: () => [
    { sort: 'createdAt', direction: 'desc' },
    vi.fn(),
  ],
}));

vi.mock('next/navigation', async importOriginal => {
  const actual = await importOriginal<typeof import('next/navigation')>();
  return {
    ...actual,
    usePathname: () => '/demo/releases',
    useSearchParams: () => new URLSearchParams(captureQuery.value),
    useRouter: () => ({
      push: vi.fn(),
      replace: vi.fn(),
      refresh: vi.fn(),
      back: vi.fn(),
      forward: vi.fn(),
      prefetch: vi.fn(),
    }),
  };
});

// ─── Drizzle cycle prevention ────────────────────────────────────────────────
// The worktree installs its own copy of drizzle-orm under a different real-path
// than the monorepo root copy. When Node v22+ resolves the module graph it sees
// two distinct module identities for drizzle-orm and, combined with the
// profiles ↔ waitlist mutual FK cycle that drizzle schema files use, throws
// ERR_REQUIRE_CYCLE_MODULE. We break the cycle by short-circuiting every
// 'use server' action file that directly imports drizzle-orm before the
// component tree is evaluated.
vi.mock('@/app/app/(shell)/dashboard/actions/dashboard-data', () => ({
  getDashboardData: vi.fn(),
  getDashboardDataFresh: vi.fn(),
  getDashboardDataCached: vi.fn(),
  prefetchDashboardData: vi.fn(),
}));

vi.mock('@/app/app/(shell)/dashboard/actions', () => ({
  getDashboardData: vi.fn(),
  getDashboardDataFresh: vi.fn(),
  getDashboardDataCached: vi.fn(),
  prefetchDashboardData: vi.fn(),
}));

// releases/actions.ts is imported by ReleaseProviderMatrix (via column-renderers
// → AvailabilityCell) and directly imports drizzle-orm — mock it to stop the
// schema evaluation chain.
vi.mock('@/app/app/(shell)/dashboard/releases/actions', () => ({
  connectSpotifyArtist: vi.fn(),
  getSpotifyImportPollSnapshot: vi.fn(),
  connectAppleMusicArtist: vi.fn(),
  rescanAppleMusicLinks: vi.fn(),
  rescanIsrcLinks: vi.fn(),
  revertReleaseArtwork: vi.fn(),
  refreshRelease: vi.fn(),
  getReleases: vi.fn(),
  loadReleaseMatrix: vi.fn(),
  deleteRelease: vi.fn(),
  createRelease: vi.fn(),
  updateRelease: vi.fn(),
  saveProviderOverride: vi.fn(),
  resetProviderOverride: vi.fn(),
  saveCanvasStatus: vi.fn(),
  savePrimaryIsrc: vi.fn(),
  saveReleaseLyrics: vi.fn(),
  saveReleaseMetadata: vi.fn(),
  saveReleaseStatus: vi.fn(),
  saveReleaseTargetPlaylists: vi.fn(),
  formatReleaseLyrics: vi.fn(),
  updateAllowArtworkDownloads: vi.fn(),
  syncFromSpotify: vi.fn(),
  importSpotifyReleases: vi.fn(),
}));

// tour-dates/actions.ts is also a 'use server' file that imports drizzle-orm.
vi.mock('@/app/app/(shell)/dashboard/tour-dates/actions', () => ({
  getTourDates: vi.fn(),
  createTourDate: vi.fn(),
  updateTourDate: vi.fn(),
  deleteTourDate: vi.fn(),
}));

// Stub DashboardDataContext so it never imports from the barrel.
vi.mock('@/app/app/(shell)/dashboard/DashboardDataContext', () => ({
  DashboardDataContext: {
    Provider: ({ children }: { children: React.ReactNode }) => children,
    Consumer: () => null,
    displayName: 'DashboardDataContext',
  },
  DashboardDataProvider: ({
    children,
  }: {
    value: unknown;
    children: React.ReactNode;
  }) => <>{children}</>,
  useDashboardData: () => ({
    user: null,
    creatorProfiles: [],
    identities: [],
    selectedProfile: null,
    activeIdentity: null,
    needsOnboarding: false,
    sidebarCollapsed: false,
    hasSocialLinks: false,
    hasMusicLinks: false,
    isAdmin: false,
    tippingStats: {
      tipClicks: 0,
      qrTipClicks: 0,
      linkTipClicks: 0,
      tipsSubmitted: 0,
      totalReceivedCents: 0,
      monthReceivedCents: 0,
    },
    profileCompletion: {
      percentage: 0,
      completedCount: 0,
      totalCount: 4,
      steps: [],
      profileIsLive: false,
    },
  }),
}));

// Load the real lazy drawer before timing UI interactions, rather than timing
// Vitest's cold module transforms as part of the track-number regression.
await import('@/components/organisms/release-sidebar');

const { HERO_SHELL_RELEASES, HERO_SHELL_TITLE_DENYLIST } = await import(
  '@/features/demo/hero-shell-releases'
);
const { HeroShellCapture } = await import(
  '@/app/dev/hero-shell/HeroShellCapture'
);

function renderHero(props: { hoverSlug?: string } = {}) {
  return render(
    <NuqsTestingAdapter>
      <HeroShellCapture {...props} />
    </NuqsTestingAdapter>
  );
}

function rowFor(releaseId: string): HTMLElement {
  const row = document.querySelector<HTMLElement>(
    `[data-shell-release-row][data-release-id="${releaseId}"]`
  );
  if (!row) throw new Error(`No row for ${releaseId}`);
  return row;
}

function railLink(slug: string) {
  return screen.findByText(`jov.ie/timwhite/${slug}`, undefined, {
    timeout: 8000,
  });
}

const HERO_TIMEOUT_MS = 30_000;

describe('hero shell capture (/dev/hero-shell)', () => {
  afterEach(() => {
    cleanup();
  }, HERO_TIMEOUT_MS);

  it(
    'never includes a private/never-push title (denylist)',
    () => {
      const haystack = JSON.stringify(HERO_SHELL_RELEASES).toLowerCase();
      for (const denied of HERO_SHELL_TITLE_DENYLIST) {
        expect(haystack).not.toContain(denied.toLowerCase());
        expect(haystack).not.toContain(
          denied.toLowerCase().replaceAll(' ', '-')
        );
      }
      expect(HERO_SHELL_TITLE_DENYLIST).toContain('Seaside Heights');
    },
    HERO_TIMEOUT_MS
  );

  it(
    'has real artwork for every row, so no placeholder glyph can render',
    async () => {
      const { existsSync, statSync } = await import('node:fs');
      const { resolve } = await import('node:path');
      for (const release of HERO_SHELL_RELEASES) {
        const art = release.artworkUrl ?? '';
        expect(art, `${release.title} needs artwork`).toMatch(
          /^\/img\/releases\//
        );
        const file = resolve(__dirname, '../../../public', art.slice(1));
        expect(existsSync(file), `${art} exists`).toBe(true);
        expect(statSync(file).size, `${art} is not empty`).toBeGreaterThan(100);
      }
    },
    HERO_TIMEOUT_MS
  );

  it(
    'seeds the full discography with the first release open in the rail',
    async () => {
      renderHero();
      await screen.findByTestId('releases-matrix');

      for (const release of HERO_SHELL_RELEASES) {
        expect(rowFor(release.id)).toBeTruthy();
      }
      expect(HERO_SHELL_RELEASES.length).toBeGreaterThanOrEqual(12);
      expect(
        new Set(HERO_SHELL_RELEASES.map(release => release.releaseType))
      ).toEqual(new Set(['single', 'music_video']));
      expect(await railLink('the-deep-end')).toBeTruthy();
    },
    HERO_TIMEOUT_MS
  );

  it(
    '?hover=<slug> chooses which release the rail shows',
    async () => {
      renderHero({ hoverSlug: 'supernova-girl' });
      expect((await railLink('supernova-girl')).textContent).toBe(
        'jov.ie/timwhite/supernova-girl'
      );
    },
    HERO_TIMEOUT_MS
  );

  it(
    'renders every title in full, with no title ellipsis pre-applied',
    async () => {
      renderHero();
      await screen.findByTestId('releases-matrix');

      for (const release of HERO_SHELL_RELEASES) {
        expect(
          within(rowFor(release.id)).getByText(release.title).textContent
        ).toBe(release.title);
      }
    },
    HERO_TIMEOUT_MS
  );

  it(
    'gives the title column priority: meta columns hide by list width, never by viewport',
    async () => {
      renderHero();
      await screen.findByTestId('releases-matrix');

      const list = document.querySelector('ul[aria-label="Releases"]');
      expect(list?.closest('[class*="@container"]')).not.toBeNull();

      const row = rowFor(HERO_SHELL_RELEASES[0].id);
      const metaColumns = [
        ...row.querySelectorAll<HTMLElement>(
          'div.hidden.shrink-0, span.hidden'
        ),
      ];
      expect(metaColumns.length).toBeGreaterThanOrEqual(3);
      for (const column of metaColumns) {
        expect(column.className).toMatch(/@(lg|2xl|3xl|4xl):/);
        expect(column.className).not.toMatch(/(^|\s)(md|lg|xl|2xl):/);
      }
    },
    HERO_TIMEOUT_MS
  );

  it(
    'swaps the right rail to the hovered release',
    async () => {
      const user = userEvent.setup();
      renderHero();
      await railLink('the-deep-end');

      await user.hover(rowFor('tim-doge-to-mars'));
      expect(await railLink('doge-to-mars')).toBeTruthy();

      await user.hover(rowFor('tim-this-is-love'));
      expect(await railLink('this-is-love')).toBeTruthy();
      await waitFor(() =>
        expect(screen.queryByText('jov.ie/timwhite/doge-to-mars')).toBeNull()
      );
    },
    HERO_TIMEOUT_MS
  );

  it(
    'keeps the hovered release when the seed check runs after the hover',
    async () => {
      const seedChecks: Array<() => void> = [];
      const realSetInterval = window.setInterval.bind(window);
      const spy = vi.spyOn(window, 'setInterval').mockImplementation(((
        handler: () => void,
        ms?: number
      ) => {
        if (ms !== 150) return realSetInterval(handler, ms);
        seedChecks.push(handler);
        return 0;
      }) as typeof window.setInterval);
      try {
        const user = userEvent.setup();
        renderHero();
        await screen.findByTestId('releases-matrix');
        expect(seedChecks).toHaveLength(1);
        act(() => seedChecks[0]());
        await railLink('the-deep-end');

        await user.hover(rowFor('tim-doge-to-mars'));
        await railLink('doge-to-mars');
        act(() => seedChecks[0]());

        expect(screen.getByText('jov.ie/timwhite/doge-to-mars')).toBeTruthy();
        expect(screen.queryByText('jov.ie/timwhite/the-deep-end')).toBeNull();
      } finally {
        spy.mockRestore();
      }
    },
    HERO_TIMEOUT_MS
  );

  it(
    'does nothing on click: the rail stays, no navigation',
    async () => {
      const user = userEvent.setup();
      renderHero();
      await railLink('the-deep-end');
      const before = window.location.href;

      const row = rowFor('tim-doge-to-mars');
      await user.hover(row);
      await railLink('doge-to-mars');
      // A click on the already-selected row would toggle the rail shut in the
      // real app; here it must do nothing.
      await user.click(row);
      await user.click(row);

      expect(window.location.href).toBe(before);
      expect(screen.getByText('jov.ie/timwhite/doge-to-mars')).toBeTruthy();
    },
    HERO_TIMEOUT_MS
  );

  it(
    'renders no dev or app chrome and pins the frame size',
    async () => {
      const { container } = render(
        <NuqsTestingAdapter>
          <HeroShellCapture width={1600} height={667} />
        </NuqsTestingAdapter>
      );
      await screen.findByTestId('releases-matrix');
      const frame = container.querySelector<HTMLElement>('[data-hero-capture]');
      expect(frame?.style.width).toBe('1600px');
      expect(frame?.style.height).toBe('667px');
      const css = frame?.querySelector('style')?.textContent ?? '';
      for (const hidden of [
        'nextjs-portal',
        "[data-testid='dev-toolbar']",
        "[data-testid='cookie-banner']",
        '[data-dock-slot]',
      ]) {
        expect(css).toContain(hidden);
      }
    },
    HERO_TIMEOUT_MS
  );
});
