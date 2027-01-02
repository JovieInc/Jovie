import { screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { expect, it } from 'vitest';
import { HOSTNAME } from '@/constants/domains';
import type { ProfileDesktopSurface } from '@/features/profile/templates/ProfileDesktopSurface';
import type { Artist } from '@/types/db';

export function registerDesktopCaptionTests(
  renderDesktopSurface: (
    props: Partial<ComponentProps<typeof ProfileDesktopSurface>>
  ) => void,
  artist: Artist & { tagline: string }
) {
  it('keeps the portrait decorative and puts the address and alerts beside it', () => {
    renderDesktopSurface({
      latestRelease: {
        title: 'Never Say A Word',
        slug: 'never-say-a-word',
        artworkUrl: 'https://example.com/release.jpg',
        releaseDate: '2026-01-01T00:00:00.000Z',
        releaseType: 'single',
      },
      profileSettings: { showOldReleases: true },
    });

    const portrait = screen.getByTestId('profile-desktop-cover');
    expect(portrait).toHaveAttribute('aria-hidden', 'true');
    expect(within(portrait).queryByTestId('profile-header')).toBeNull();
    const caption = within(screen.getByTestId('profile-desktop-caption'));
    expect(caption.getByRole('link', { name: artist.name })).toHaveAttribute(
      'href',
      `/${artist.handle}`
    );
    expect(
      caption.getByRole('img', { name: 'Verified Jovie Profile' })
    ).toBeVisible();
    expect(caption.queryByText('Never Say A Word')).toBeNull();
    expect(caption.getByText(`${HOSTNAME}/${artist.handle}`)).toBeVisible();
    expect(caption.getByRole('button', { name: 'Get Alerts' })).toBeVisible();
  });

  it('does not caption an unpublished release or mark an unverified artist verified', () => {
    renderDesktopSurface({
      artist: { ...artist, is_verified: false },
      latestRelease: {
        title: 'Unannounced',
        slug: 'unannounced',
        artworkUrl: 'https://example.com/release.jpg',
        releaseDate: '2099-01-01T00:00:00.000Z',
        releaseType: 'single',
      },
    });

    const caption = within(screen.getByTestId('profile-desktop-caption'));
    expect(caption.getByText(`${HOSTNAME}/${artist.handle}`)).toBeVisible();
    expect(caption.queryByText('Unannounced')).toBeNull();
    expect(
      caption.queryByRole('img', { name: 'Verified Jovie Profile' })
    ).toBeNull();
  });
}
