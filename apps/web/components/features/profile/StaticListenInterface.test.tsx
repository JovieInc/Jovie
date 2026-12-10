import { act, fireEvent, render, screen, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  AUDIENCE_SPOTIFY_PREFERRED_COOKIE,
  LISTEN_COOKIE,
} from '@/constants/app';
import { track } from '@/lib/analytics';
import { getDSPDeepLinkConfig, openDeepLink } from '@/lib/deep-links';
import type { AvailableDSP } from '@/lib/dsp';
import { toGenericPlatformLink } from '@/lib/platform-links';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { Artist } from '@/types/db';
import { StaticListenInterface } from './StaticListenInterface';

vi.mock('@/lib/flags/client', () => ({
  useAppFlag: () => false,
}));

vi.mock('@/lib/analytics', () => ({
  track: vi.fn(),
}));

vi.mock('@/lib/deep-links', () => ({
  getDSPDeepLinkConfig: vi.fn(() => null),
  openDeepLink: vi.fn(),
}));

const artist = {
  id: 'artist-1',
  owner_user_id: 'user-1',
  name: 'Tim White',
  handle: 'tim',
  spotify_id: '4u',
  location: null,
  hometown: null,
  career_highlights: null,
  is_verified: true,
  active_since_year: null,
  published: true,
  is_featured: false,
  marketing_opt_out: false,
  created_at: '2026-04-24T00:00:00.000Z',
} satisfies Artist;

const dsps = [
  {
    key: 'spotify',
    name: 'Spotify',
    url: 'https://open.spotify.com/artist/4u',
    config: {
      name: 'Spotify',
      color: '#1DB954',
      textColor: '#FFFFFF',
      logoSvg: '<svg />',
    },
  },
  {
    key: 'apple_music',
    name: 'Apple Music',
    url: 'https://music.apple.com/artist/4u',
    config: {
      name: 'Apple Music',
      color: '#FA243C',
      textColor: '#FFFFFF',
      logoSvg: '<svg />',
    },
  },
] satisfies AvailableDSP[];

describe('StaticListenInterface', () => {
  afterEach(() => {
    vi.restoreAllMocks();
    vi.clearAllMocks();
    vi.mocked(getDSPDeepLinkConfig).mockReturnValue(null);
    vi.useRealTimers();
    localStorage.removeItem(LISTEN_COOKIE);
    document.cookie = `${LISTEN_COOKIE}=; path=/; max-age=0`;
    document.cookie = `${AUDIENCE_SPOTIFY_PREFERRED_COOKIE}=; path=/; max-age=0`;
  });

  it('keeps a generic platform link usable without identifying it as a DSP', async () => {
    const instagram = toGenericPlatformLink(
      'instagram',
      'https://www.instagram.com/timwhite'
    );
    expect(instagram).not.toBeNull();
    const open = vi.spyOn(globalThis, 'open').mockReturnValue(null);

    render(
      <StaticListenInterface
        artist={artist}
        handle='tim'
        dspsOverride={[...dsps, instagram!]}
      />
    );

    const listbox = screen.getByRole('listbox', { name: 'Streaming services' });
    fireEvent.keyDown(listbox, { key: 'End' });
    expect(
      within(listbox).getByRole('option', { selected: true })
    ).toHaveTextContent('Instagram');
    const action = screen.getByRole('button', {
      name: 'Listen with Instagram',
    });
    expect(action).toHaveAttribute(
      'data-dsp-provider',
      expect.stringMatching(/^link_/)
    );
    expect(screen.queryByRole('link')).not.toBeInTheDocument();

    fireEvent.click(action);
    expect(open).toHaveBeenCalledExactlyOnceWith(
      instagram!.url,
      '_blank',
      'noopener,noreferrer'
    );
    expect(localStorage.getItem(LISTEN_COOKIE)).toBe(instagram!.key);
    expect(document.cookie).toContain(`${LISTEN_COOKIE}=${instagram!.key}`);
  });

  it('exposes ordered providers in one listbox without opening or remembering a selection', async () => {
    const open = vi.spyOn(globalThis, 'open').mockReturnValue(null);
    const { container } = render(
      <StaticListenInterface artist={artist} handle='tim' dspsOverride={dsps} />
    );

    const listbox = screen.getByRole('listbox', { name: 'Streaming services' });
    expect(
      within(listbox)
        .getAllByRole('option')
        .map(option => option.textContent)
    ).toEqual(['Spotify', 'Apple Music']);
    expect(screen.getAllByRole('button')).toHaveLength(1);
    expect(
      screen.getByRole('button', { name: 'Listen with Spotify' })
    ).toHaveAttribute('data-dsp-provider', 'spotify');

    listbox.focus();
    fireEvent.keyDown(listbox, { key: 'ArrowDown' });
    expect(listbox).toHaveFocus();
    expect(
      screen.getByRole('button', { name: 'Listen with Apple Music' })
    ).toHaveAttribute('data-dsp-provider', 'apple_music');
    expect(open).not.toHaveBeenCalled();
    expect(openDeepLink).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
    expect(localStorage.getItem(LISTEN_COOKIE)).toBeNull();
    expect(document.cookie).not.toContain(`${LISTEN_COOKIE}=`);
    expect(
      screen.getByText('Your preferred app opens first next time.')
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('explains when the profile has no streaming links', async () => {
    const { container } = render(
      <StaticListenInterface artist={artist} handle='tim' dspsOverride={[]} />
    );

    expect(
      screen.getByText('Streaming links aren’t available for this profile yet.')
    ).toBeInTheDocument();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('keeps standalone pickers compact and lets embedded pickers fill their panel', () => {
    const { container, rerender } = render(
      <StaticListenInterface artist={artist} handle='tim' dspsOverride={dsps} />
    );

    expect(container.firstElementChild).toHaveClass('w-full', 'max-w-sm');

    rerender(
      <StaticListenInterface
        artist={artist}
        handle='tim'
        dspsOverride={dsps}
        containerWidth='full'
      />
    );

    expect(container.firstElementChild).toHaveClass('w-full');
    expect(container.firstElementChild).not.toHaveClass('max-w-sm');
  });

  it('hides the help text when asked', () => {
    render(
      <StaticListenInterface
        artist={artist}
        handle='tim'
        dspsOverride={dsps}
        hideHelpText
      />
    );

    expect(
      screen.queryByText('Your preferred app opens first next time.')
    ).not.toBeInTheDocument();
  });

  it('has one action and no picker for a single provider', () => {
    render(
      <StaticListenInterface
        artist={artist}
        handle='tim'
        dspsOverride={[dsps[0]]}
      />
    );
    expect(
      screen.getByRole('button', { name: 'Listen with Spotify' })
    ).toBeVisible();
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
  });

  it('remembers and tracks activation, tries the native handoff, then falls back if it fails', async () => {
    const open = vi.spyOn(globalThis, 'open').mockReturnValue(null);
    const config = { name: 'Spotify', webFallback: dsps[0].url };
    vi.mocked(getDSPDeepLinkConfig).mockReturnValueOnce(config);
    vi.mocked(openDeepLink).mockRejectedValueOnce(new Error('Unavailable'));

    render(
      <StaticListenInterface
        artist={artist}
        handle='tim'
        dspsOverride={dsps}
        enableDynamicEngagement
      />
    );
    await act(async () => {
      fireEvent.click(
        screen.getByRole('button', { name: 'Listen with Spotify' })
      );
    });
    expect(openDeepLink).toHaveBeenCalledExactlyOnceWith(dsps[0].url, config);
    expect(open).toHaveBeenCalledExactlyOnceWith(
      dsps[0].url,
      '_blank',
      'noopener,noreferrer'
    );
    expect(track).toHaveBeenCalledExactlyOnceWith(
      'listen_click',
      expect.objectContaining({
        handle: 'tim',
        platform: 'spotify',
        cta_location: 'listen_provider_row',
      })
    );
    expect(localStorage.getItem(LISTEN_COOKIE)).toBe('spotify');
    expect(document.cookie).toContain(`${LISTEN_COOKIE}=spotify`);
    expect(document.cookie).toContain(`${AUDIENCE_SPOTIFY_PREFERRED_COOKIE}=1`);
  });

  it('locks the CTA while opening and restores it without resetting the provider', async () => {
    vi.useFakeTimers();
    const open = vi.spyOn(globalThis, 'open').mockReturnValue(null);
    render(
      <StaticListenInterface artist={artist} handle='tim' dspsOverride={dsps} />
    );

    fireEvent.keyDown(screen.getByRole('listbox'), { key: 'ArrowDown' });
    fireEvent.click(
      screen.getByRole('button', { name: 'Listen with Apple Music' })
    );
    const opening = screen.getByRole('button', {
      name: 'Opening… with Apple Music',
    });
    expect(opening).toBeDisabled();
    fireEvent.click(opening);
    expect(open).toHaveBeenCalledExactlyOnceWith(
      dsps[1].url,
      '_blank',
      'noopener,noreferrer'
    );

    await act(() => vi.advanceTimersByTimeAsync(1000));
    expect(
      screen.getByRole('button', { name: 'Listen with Apple Music' })
    ).toBeEnabled();
  });

  it('renders the preview passively without a usable CTA or side effects', async () => {
    const open = vi.spyOn(globalThis, 'open').mockReturnValue(null);
    const { container } = render(
      <StaticListenInterface
        artist={artist}
        handle='tim'
        dspsOverride={dsps}
        renderMode='preview'
      />
    );

    expect(screen.queryByRole('link')).not.toBeInTheDocument();
    const previewAction = screen.getByRole('button', {
      name: 'Listen with Spotify',
    });
    expect(previewAction).toBeVisible();
    expect(previewAction).toBeDisabled();
    expect(previewAction.closest('[inert]')).not.toBeNull();
    fireEvent.click(previewAction);
    expect(open).not.toHaveBeenCalled();
    expect(track).not.toHaveBeenCalled();
    expect(localStorage.getItem(LISTEN_COOKIE)).toBeNull();
    await expectNoA11yViolations(container);
  });
});
