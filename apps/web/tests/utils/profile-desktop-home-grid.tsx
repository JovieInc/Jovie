import { screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { expect, it, vi } from 'vitest';
import {
  HOMEPAGE_PROFILE_PREVIEW_DRAWER_RELEASES,
  HOMEPAGE_PROFILE_PREVIEW_RELEASES,
} from '@/components/features/home/homepage-profile-preview-fixture';
import type { ProfileDesktopSurface } from '@/features/profile/templates/ProfileDesktopSurface';
import type { TourDateViewModel } from '@/lib/tour-dates/types';
import type { LegacySocialLink } from '@/types/db';

/** JOV-17937: adaptive hero (circle portrait or real banner), work and support below. */
export function registerDesktopHomeGridTests(
  renderDesktopSurface: (
    props: Partial<ComponentProps<typeof ProfileDesktopSurface>>
  ) => void,
  upcomingShow: TourDateViewModel
) {
  it('locks the two-column D9kdx home grid (JOV-17937)', () => {
    const onDrawerViewChange = vi.fn();
    renderDesktopSurface({
      socialLinks: [
        {
          id: 'venmo-1',
          platform: 'venmo',
          url: 'https://venmo.com/timwhite',
        } as LegacySocialLink,
      ],
      photoDownloadSizes: [],
      tourDates: [upcomingShow],
      onModeSelect: vi.fn(),
      onDrawerViewChange,
      showPayButton: true,
      releases: [...HOMEPAGE_PROFILE_PREVIEW_DRAWER_RELEASES],
      latestRelease: HOMEPAGE_PROFILE_PREVIEW_RELEASES.live,
    });

    expect(screen.getByTestId('profile-desktop-surface')).toHaveAttribute(
      'data-mode',
      'profile'
    );
    // Adaptive hero (Tim, 2026-12-23): no banner, so the person is a
    // circle beside the name; the work and support sit in two columns.
    const identity = screen.getByTestId('profile-desktop-identity');
    expect(identity).toHaveAttribute('data-hero', 'portrait');
    expect(screen.queryByTestId('profile-desktop-hero-banner')).toBeNull();
    const cover = screen.getByTestId('profile-desktop-cover');
    expect(cover).toHaveClass('rounded-full', 'size-40');
    expect(within(cover).queryByTestId('profile-desktop-caption')).toBeNull();
    expect(identity).toContainElement(
      screen.getByTestId('profile-desktop-caption')
    );
    expect(screen.getByTestId('profile-desktop-action-row')).toHaveClass(
      'flex-nowrap'
    );
    expect(screen.getByTestId('profile-desktop-columns')).toHaveClass(
      '[@media(min-width:1180px)]:grid-cols-12'
    );
    expect(screen.queryByTestId('profile-desktop-side-rail')).toBeNull();

    const secondary = screen.getByTestId('profile-desktop-secondary-grid');
    expect(secondary).toHaveClass(
      'min-w-0',
      '[@media(min-width:1180px)]:col-span-7'
    );
    const aside = screen.getByTestId('profile-desktop-aside');
    expect(aside).toHaveClass('[@media(min-width:1180px)]:col-span-5');
    const work = within(secondary).getByText('Selected work');
    const pay = within(aside).getByText('Pay Tim White');
    const events = within(aside).getByText('Events');
    expect(
      work.compareDocumentPosition(pay) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      pay.compareDocumentPosition(events) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      within(secondary).getByRole('button', { name: 'View all' })
    ).toBeInTheDocument();
    // Newest release leads; with Events showing, one more row follows.
    expect(
      within(secondary).getByTestId('profile-desktop-lead-release')
    ).toBeInTheDocument();
    expect(
      within(secondary).getAllByTestId('profile-desktop-work-row')
    ).toHaveLength(1);
    expect(screen.queryByText('Latest Release')).toBeNull();
    expect(screen.getByTestId('profile-desktop-payments-card')).toBeVisible();
    expect(screen.getByText('Send support directly.')).toBeVisible();
    screen.getByTestId('profile-desktop-open-payments').click();
    expect(onDrawerViewChange).toHaveBeenCalledWith('pay');
  });

  it('shows a real wide banner above a smaller circular portrait (JOV-17937)', () => {
    renderDesktopSurface({
      releases: [...HOMEPAGE_PROFILE_PREVIEW_DRAWER_RELEASES],
      banner: { url: '/banner.webp', width: 2400, height: 800 },
    });
    expect(screen.getByTestId('profile-desktop-identity')).toHaveAttribute(
      'data-hero',
      'banner'
    );
    expect(screen.getByTestId('profile-desktop-hero-banner')).toBeVisible();
    expect(screen.getByTestId('profile-desktop-cover')).toHaveClass(
      'rounded-full',
      'size-24'
    );
  });

  it('never shows a portrait-shaped image as the banner (JOV-17937)', () => {
    renderDesktopSurface({
      releases: [...HOMEPAGE_PROFILE_PREVIEW_DRAWER_RELEASES],
      banner: { url: '/portrait.jpg', width: 1200, height: 1600 },
    });
    expect(screen.queryByTestId('profile-desktop-hero-banner')).toBeNull();
    expect(screen.getByTestId('profile-desktop-identity')).toHaveAttribute(
      'data-hero',
      'portrait'
    );
  });

  it('gives the work the full row when nothing sits beside it', () => {
    renderDesktopSurface({
      tourDates: [],
      showPayButton: false,
      allowFanCapture: false,
      socialLinks: [],
      releases: [...HOMEPAGE_PROFILE_PREVIEW_DRAWER_RELEASES],
    });
    expect(screen.queryByTestId('profile-desktop-aside')).toBeNull();
    expect(screen.getByTestId('profile-desktop-secondary-grid')).toHaveClass(
      '[@media(min-width:1180px)]:col-span-12'
    );
  });
}
