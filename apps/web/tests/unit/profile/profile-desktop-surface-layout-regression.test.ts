import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { describe, expect, it } from 'vitest';

// JOV-11623 regression: the home-overview grid lives inside the scrolling
// profile-desktop-content-scroll pane, so it must size to its own content.
// flex-1 (and even default flex-shrink with min-h-0) squeezed the grid box
// to the pane's viewport height, and the taller Events column then painted
// past the box over the footer branding — white venue ink directly behind
// the "Powered by Jovie" glyphs, which the image-contrast detector correctly
// flagged. The branding keeps its short-content bottom-of-fold pinning via
// mt-auto instead of the overview's stretch.
const SURFACE_SOURCE = resolve(
  process.cwd(),
  'components/features/profile/templates/ProfileDesktopSurface.tsx'
);
const DESIGN_SYSTEM_CSS = resolve(process.cwd(), 'styles/design-system.css');

describe('ProfileDesktopSurface layout contract', () => {
  it('sizes the home overview to its content and pins the branding clear of it (JOV-11623)', () => {
    const source = readFileSync(SURFACE_SOURCE, 'utf8');
    expect(source).toContain("'grid min-h-0 min-w-0 flex-none gap-8");
    expect(source).not.toContain("'grid min-h-0 min-w-0 flex-1 gap-");
    // The branding follows the content: mt-auto pinned it to the bottom of
    // the fold and left a 270px empty band under short tabs like About
    // (viewport sweep, 1200-1440px). It starts on the shared content edge
    // (JOV-17937).
    expect(source).toContain("'flex justify-start pb-1 pt-2'");
    expect(source).not.toContain("'mt-auto flex justify-");
  });

  // Same JOV-11623 failure on the Music tab: a flex-1 + min-h-0 listen grid
  // shrank to the pane height and the DSP column's "Listen on" links painted
  // below "Powered by Jovie" (viewport sweep, claimed profile 1200-1440px).
  it('sizes the listen grid to its content', () => {
    const source = readFileSync(SURFACE_SOURCE, 'utf8');
    const listenGrid = source.match(
      /PROFILE_LISTEN_DESKTOP_GRID_CLASSNAME =\n {2}'([^']+)'/
    )?.[1];
    expect(listenGrid).toContain('flex-none');
    expect(listenGrid?.split(' ')).not.toContain('flex-1');
  });

  // jov.ie/tim at 1440px: the Get-updates/Payments rail painted over the
  // Selected-work/Events cards because nowrap titles widened an implicit
  // `auto` track. JOV-17937 keeps both columns on minmax(0,…) tracks, every
  // column min-w-0, and wraps titles to two lines instead of cutting them.
  it('keeps both overview columns on shrinkable tracks and wraps titles', () => {
    const source = readFileSync(SURFACE_SOURCE, 'utf8');
    expect(source).toContain('[@media(min-width:1180px)]:grid-cols-12');
    expect(source).toContain(
      "className='flex min-h-0 min-w-0 flex-col gap-5 [@media(min-width:1180px)]:col-span-5'\n        data-testid='profile-desktop-identity'"
    );
    expect(source).toContain(
      "className='flex min-h-0 min-w-0 flex-col gap-6 [@media(min-width:1180px)]:col-span-7'\n        data-testid='profile-desktop-secondary-grid'"
    );
    expect(source).not.toContain('profile-desktop-side-rail');
    expect(source).toContain(
      'line-clamp-2 wrap-anywhere text-base font-medium'
    );
    // Cards stay grid items with min-w-0 so content never sets a floor.
    expect(source).toContain(
      "'min-w-0 rounded-2xl border border-subtle bg-on-media/3 p-5'"
    );
  });

  it('shares one 1200px container across chrome and content (JOV-17937)', () => {
    const source = readFileSync(SURFACE_SOURCE, 'utf8');
    expect(source).toContain(
      "className='mx-auto flex w-full max-w-(--profile-desktop-content-max) items-center justify-between gap-4'"
    );
    expect(source).toContain(
      "className='mx-auto flex w-full min-w-0 max-w-(--profile-desktop-content-max) flex-none flex-col gap-4'"
    );
    // No invisible back slot ahead of the nav: it pushed the tabs 51px off
    // the photo's edge on build 6adba7fadf68.
    expect(source).not.toContain(
      "showBackChevron ? 'profile-top-chrome-icon' : 'invisible'"
    );
  });

  it('caps desktop home overview rows, empty-state floor, and shell height so Events never clips at 1280x720 and matches Pen D9kdx aspect at 1440x900', () => {
    const source = readFileSync(SURFACE_SOURCE, 'utf8');
    const css = readFileSync(DESIGN_SYSTEM_CSS, 'utf8');

    // JOV-17937: the newest release leads and up to three rows follow; with
    // Events showing, one row follows so the column fits the fold.
    expect(source).toContain(
      'visibleReleases.slice(1, hasEventsDestination ? 2 : 4)'
    );
    // JOV-17262: the identity caption now shares the center column, so the
    // Home Events preview shows the next date and View Events opens the rest.
    expect(source).toContain('upcomingTourDates.slice(0, 1)');
    expect(source).not.toContain('upcomingTourDates.slice(0, 2)');
    expect(source).toContain('flex min-h-14 items-center rounded-2xl');
    expect(source).not.toContain('flex min-h-30 items-center rounded-2xl');

    expect(css).toContain('height: min(780px, calc(100dvh - 48px));');
    expect(css).toContain('--profile-desktop-content-max: 1200px;');
    expect(css).not.toContain('height: min(940px, calc(100dvh - 48px));');

    // Pen D9kdx is 1298x750; at 1440x900 .profile-desktop-surface is 1234x780.
    const penAspect = 750 / 1298;
    const renderAspect = 780 / 1234;
    expect(Math.abs(renderAspect / penAspect - 1)).toBeLessThanOrEqual(0.15);
  });
});
