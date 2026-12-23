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

/** JOV-17937: the two-column D9kdx home grid, photo and identity left. */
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
    expect(screen.getByTestId('profile-desktop-home-overview')).toHaveClass(
      '[@media(min-width:1180px)]:grid-cols-12'
    );
    expect(screen.queryByTestId('profile-desktop-side-rail')).toBeNull();
    // The photo stretches with the row so the identity column ends on the
    // work column's last row; the caption is never set on the photo.
    const identity = screen.getByTestId('profile-desktop-identity');
    expect(identity).toHaveClass('[@media(min-width:1180px)]:col-span-5');
    const cover = screen.getByTestId('profile-desktop-cover');
    expect(cover).toHaveClass('flex-1', 'min-h-80');
    expect(within(cover).queryByTestId('profile-desktop-caption')).toBeNull();
    expect(identity).toContainElement(
      screen.getByTestId('profile-desktop-caption')
    );
    expect(screen.getByTestId('profile-desktop-action-row')).toHaveClass(
      'flex-nowrap'
    );

    const secondary = screen.getByTestId('profile-desktop-secondary-grid');
    expect(secondary).toHaveClass(
      'min-w-0',
      '[@media(min-width:1180px)]:col-span-7'
    );
    const work = within(secondary).getByText('Selected work');
    const pay = within(secondary).getByText('Pay Tim White');
    const events = within(secondary).getByText('Events');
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
}
