import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import {
  canvasPaint,
  composite,
  paintOf,
  resolveToken,
  SPOTIFY_CTA_SELECTOR,
  SPOTIFY_PLAYLIST_ID,
  SPOTIFY_URL,
} from '@/tests/utils/ctaPaint';
import {
  PlaylistDetailContent,
  type PlaylistDetailData,
} from './PlaylistDetailContent';
import {
  PLAYLIST_DETAIL_STORY_PLAYLIST,
  PLAYLIST_DETAIL_STORY_TRACKS,
} from './PlaylistDetailContent.stories';

/**
 * TIM-92 render proof. The trusted literal guard
 * (`tests/unit/app/public-playlists-cta-style-guard.test.ts`) proves a class
 * string exists; these stories prove what it paints in a real browser: the
 * neutral surface per theme, the provider hue on the glyph only, and the pill
 * geometry. Pointer hover, keyboard focus and link activation need real
 * browser input and live in `tests/e2e/storybook-public-playlist-cta-token-parity.spec.ts`.
 *
 * The synthetic Spotify id exists only so the provider action renders; the
 * canonical fixture deliberately omits one, and nothing here claims anything
 * about live playlist data.
 */
const PARITY_PLAYLIST: PlaylistDetailData = {
  ...PLAYLIST_DETAIL_STORY_PLAYLIST,
  spotifyPlaylistId: SPOTIFY_PLAYLIST_ID,
};

/**
 * Shipped behaviour, measured: the trusted markup carries `bg-white
 * dark:bg-surface-1` and then an unprefixed `dark:bg-surface-1/90`, so in dark
 * the resting pill paints the neutral surface at 90% alpha while light paints
 * it opaque. Hover adds nothing in either theme (`hover:bg-white` repeats the
 * light surface and dark has no hover rule). These expectations encode what
 * ships today so a regression is caught; the intent mismatch is reported
 * separately in the packet, not papered over here.
 */
type ThemeExpectation = {
  readonly theme: 'light' | 'dark';
  readonly alpha: number;
};

/** Two frame boundaries so nothing is sampled mid-transition. */
const settle = () =>
  new Promise<void>(resolve =>
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()))
  );

async function assertPaintedPill(
  canvasElement: HTMLElement,
  { theme, alpha }: ThemeExpectation
) {
  const cta = canvasElement.querySelector(SPOTIFY_CTA_SELECTOR);
  if (!cta) throw new Error('the Spotify CTA did not render');
  const glyph = cta.querySelector('svg');
  if (!glyph) throw new Error('the Spotify glyph did not render');

  const surface = resolveToken(canvasElement, '--color-bg-surface-1');
  const brand = resolveToken(canvasElement, '--color-brand-spotify');
  expect(surface.a).toBe(255);
  expect(brand.a).toBe(255);

  const pill = paintOf(cta);
  const icon = paintOf(glyph);

  // Surface: the pill paints the neutral surface token (hue always neutral;
  // alpha is the shipped per-theme value).
  expect({ ...pill.background, a: 255 }).toEqual(surface);
  expect(pill.background.a, `${theme} resting alpha`).toBe(alpha);

  // Hue: never the provider colour on the surface or the label.
  expect(pill.background).not.toEqual(brand);
  expect(pill.color).not.toEqual(brand);

  // Glyph: the provider hue lives on the icon only.
  expect(icon.color).toEqual(brand);

  // Pill geometry: full radius, touch height, real width.
  expect(parseFloat(pill.borderRadius)).toBeGreaterThanOrEqual(pill.height / 2);
  expect(pill.height).toBeGreaterThanOrEqual(44);
  expect(pill.height).toBeLessThanOrEqual(64);
  expect(pill.width).toBeGreaterThan(0);

  // Effective pixels: the translucent dark surface must composite over the
  // real canvas exactly as the token at that alpha does.
  expect(
    composite(pill.background, canvasPaint(canvasElement.ownerDocument))
  ).toEqual(
    composite(
      { ...surface, a: alpha },
      canvasPaint(canvasElement.ownerDocument)
    )
  );

  // Hover is asserted with real browser input in the Playwright spec; here the
  // resting paint is measured in a real browser for both themes, after the
  // paint has settled.
  await settle();
  const settled = paintOf(cta);
  expect(settled.opacity).toBe('1');

  // The action is a genuine link, not a scripted button.
  expect(cta.getAttribute('href')).toBe(SPOTIFY_URL);
  expect(cta.getAttribute('target')).toBe('_blank');
  expect(cta.getAttribute('rel') ?? '').toContain('noopener');
}

const meta: Meta<typeof PlaylistDetailContent> = {
  title: 'Organisms/PlaylistDetailContent CTA parity',
  component: PlaylistDetailContent,
  parameters: { layout: 'fullscreen' },
};

export default meta;
type Story = StoryObj<typeof PlaylistDetailContent>;

const playPaintedPill =
  (expectation: ThemeExpectation) =>
  async ({ canvasElement }: { readonly canvasElement: HTMLElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('link', { name: /Open in Spotify/i })
    ).toBeVisible();
    await assertPaintedPill(canvasElement, expectation);
  };

export const SpotifyOpenActionLight: Story = {
  args: {
    playlist: PARITY_PLAYLIST,
    tracks: PLAYLIST_DETAIL_STORY_TRACKS,
  },
  parameters: { themes: { themeOverride: 'light' } },
  play: playPaintedPill({ theme: 'light', alpha: 255 }),
};

export const SpotifyOpenActionDark: Story = {
  args: {
    playlist: PARITY_PLAYLIST,
    tracks: PLAYLIST_DETAIL_STORY_TRACKS,
  },
  parameters: { themes: { themeOverride: 'dark' } },
  play: playPaintedPill({ theme: 'dark', alpha: Math.round(255 * 0.9) }),
};
