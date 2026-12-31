import { act, render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import {
  arrangeCovers,
  MUSIC_STEP_SLOW_AFTER_MS,
  OnboardingMusicStep,
} from './OnboardingMusicStep';

const signOut = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useJovieAuth', () => ({ signOut }));
const release = (
  id: string,
  artworkUrl: string | null = `https://i/${id}`
) => ({
  id,
  title: `Title ${id}`,
  releaseType: 'single' as const,
  releaseDate: null,
  artworkUrl,
  spotifyUrl: `https://open.spotify.com/album/${id}`,
});
const catalog = (
  ids: string,
  total = ids.length,
  firstReleaseYear?: number
) => ({
  total,
  firstReleaseYear,
  releases: [...ids].map(id => release(id)),
});
const ARTIST = {
  id: 'artist',
  name: 'Ivo Lindqvist',
  url: 'https://open.spotify.com/artist/artist',
  imageUrl: 'https://i/photo',
};
const base = {
  artist: { ...ARTIST, catalog: catalog('abcde', 12, 2019) },
  loading: false,
  conflict: null,
  signInHref: '/signin',
  onConfirm: vi.fn(),
  onReject: vi.fn(),
};

describe('arrangeCovers', () => {
  it.each([
    ['abcdef', 'dbace'],
    ['abcd', 'bac'],
    ['abc', 'bac'],
    ['ab', 'ab'],
    ['a', 'a'],
    ['', ''],
  ])('lays out %s as %s with the newest in the middle', (ids, row) => {
    expect(
      arrangeCovers(catalog(ids))
        .map(cover => cover.id)
        .join('')
    ).toBe(row);
  });

  it('leaves out releases without a cover', () => {
    const covers = arrangeCovers({
      total: 2,
      releases: [release('a', null), release('b')],
    });
    expect(covers.map(cover => cover.id)).toEqual(['b']);
  });
});

describe('OnboardingMusicStep', () => {
  afterEach(() => vi.useRealTimers());

  it('sits on the stage step 3 shares, so the button never moves', () => {
    render(<OnboardingMusicStep {...base} />);
    expect(
      screen
        .getByRole('heading', { level: 1 })
        .closest('.system-b-onboarding-step-heading')?.nextElementSibling
    ).toHaveClass('system-b-onboarding-step-stage');
  });

  it('asks one question over the artist’s own covers', async () => {
    const analytics = await import('@/lib/analytics/signup-funnel-client');
    const setup = vi.spyOn(analytics, 'trackSetupOnce');
    const onConfirm = vi.fn();
    const onReject = vi.fn();
    const { container } = render(
      <OnboardingMusicStep
        {...base}
        onConfirm={onConfirm}
        onReject={onReject}
      />
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Ivo Lindqvist, 12 releases since 2019'
    );
    expect(screen.getAllByRole('img', { name: /^Title/ })).toHaveLength(5);
    expect(screen.getByTestId('onboarding-music-step')).toHaveFocus();
    await userEvent.click(screen.getByRole('button', { name: 'That’s Me' }));
    await userEvent.click(screen.getByRole('button', { name: 'Not me' }));
    expect(onConfirm).toHaveBeenCalledOnce();
    expect(onReject).toHaveBeenCalledOnce();
    expect(setup).toHaveBeenCalledWith({
      step: 'catalog_preview',
      reason: 'not_me',
    });
    setup.mockRestore();
    await expectNoA11yViolations(container);
  });

  it.each([
    [1, undefined, 'Ivo Lindqvist, 1 release'],
    [1, 2009, 'Ivo Lindqvist, 1 release in 2009'],
    [1204, 1968, 'Ivo Lindqvist, 1,204 releases since 1968'],
  ])('describes %i releases honestly', (total, year, text) => {
    render(
      <OnboardingMusicStep
        {...base}
        artist={{ ...ARTIST, catalog: catalog('a', total, year) }}
      />
    );
    expect(screen.getByRole('status').textContent).toBe(text);
  });

  it('shows the photo and name, and claims no count, when there are no releases', () => {
    const { container } = render(
      <OnboardingMusicStep {...base} artist={{ ...ARTIST, catalog: null }} />
    );
    expect(container.querySelector('[data-catalog-releases]')).toBeNull();
    expect(screen.queryByRole('list')).toBeNull();
    expect(screen.getByRole('status').textContent).toBe('Ivo Lindqvist');
    expect(
      container.querySelector('.system-b-onboarding-music-photo img')
    ).not.toBeNull();
    expect(screen.getByRole('button', { name: 'That’s Me' })).toBeEnabled();
  });

  it('holds both answers while Spotify is read and says when it is slow', () => {
    vi.useFakeTimers();
    render(<OnboardingMusicStep {...base} artist={null} loading />);
    expect(document.querySelectorAll('.skeleton')).toHaveLength(5);
    expect(screen.getByRole('status')).toHaveTextContent('Finding your music');
    expect(screen.getByRole('button', { name: 'That’s Me' })).toBeDisabled();
    expect(screen.getByRole('button', { name: 'Not me' })).toBeDisabled();
    act(() => vi.advanceTimersByTime(MUSIC_STEP_SLOW_AFTER_MS));
    expect(screen.getByRole('status')).toHaveTextContent(
      'Still looking on Spotify'
    );
  });

  it('switches accounts and returns with the exact artist link', async () => {
    const id = 'FictionalSun0000000001';
    render(
      <OnboardingMusicStep
        {...base}
        artist={{ ...base.artist, id }}
        signInHref={null}
        conflict='Already on Jovie.'
      />
    );
    await userEvent.click(
      screen.getByRole('button', { name: 'Switch Account' })
    );
    await vi.waitFor(() => expect(signOut).toHaveBeenCalledOnce());
    const signin = new URL(
      signOut.mock.calls[0][0].redirectUrl,
      location.origin
    );
    expect(signin.pathname).toBe('/signin');
    const back = new URL(
      signin.searchParams.get('redirect_url') ?? '',
      location.origin
    );
    expect(back.pathname).toBe('/start');
    expect(back.searchParams.get('starter_prompt')).toBe(
      'https://open.spotify.com/artist/' + id
    );
    expect(back.searchParams.get('spotify_url')).toBe(
      back.searchParams.get('starter_prompt')
    );
  });

  it('explains a claimed artist and offers no way to take it', async () => {
    const { container, rerender } = render(
      <OnboardingMusicStep {...base} conflict='Already on Jovie.' />
    );
    expect(screen.getByRole('status')).toHaveTextContent(
      'Ivo Lindqvist is already on Jovie'
    );
    expect(screen.queryByRole('button', { name: 'That’s Me' })).toBeNull();
    expect(screen.getByRole('link', { name: 'Sign In' })).toHaveAttribute(
      'href',
      '/signin'
    );
    expect(screen.getByRole('button', { name: 'Not me' })).toBeEnabled();
    await expectNoA11yViolations(container);
    rerender(
      <OnboardingMusicStep
        {...base}
        conflict='Already on Jovie.'
        signInHref={null}
      />
    );
    expect(screen.queryByRole('link', { name: 'Sign In' })).toBeNull();
    expect(
      screen.getByRole('button', { name: 'Switch Account' })
    ).toBeEnabled();
  });
});
