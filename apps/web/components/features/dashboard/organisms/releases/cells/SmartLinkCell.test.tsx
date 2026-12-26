import { TooltipProvider } from '@jovie/ui';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { toast } from '@/components/feedback';
import { PRO_PLAN_DISPLAY_NAME as PRO_NAME } from '@/lib/config/plan-prices';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { requestReleaseCopy } from '@/lib/library/artist-copy';
import { SmartLinkCell } from './SmartLinkCell';

vi.mock('@/components/feedback', () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

vi.mock('@/lib/library/artist-copy', () => ({ requestReleaseCopy: vi.fn() }));

const baseRelease: ReleaseViewModel = {
  profileId: 'profile-1',
  id: 'release-1',
  title: 'Skyline Dreams',
  slug: 'skyline-dreams',
  status: 'released',
  releaseType: 'single',
  isExplicit: false,
  releaseDate: '2026-06-15',
  totalTracks: 1,
  providers: [],
  smartLinkPath: '/smart/release-1',
};

describe('SmartLinkCell', () => {
  it('offers a next step instead of a private address', () => {
    const visitorBlocker = {
      message: 'Profile private. Check your claim.',
      href: '/claim?state=status',
    };
    render(<SmartLinkCell release={{ ...baseRelease, visitorBlocker }} />);
    expect(screen.getByText(visitorBlocker.message)).toHaveAttribute(
      'href',
      visitorBlocker.href
    );
    expect(
      screen.queryByRole('button', {
        name: /copy (smart|track|tip|share) link/i,
      })
    ).toBeNull();
  });
  it('names the canonical paid plan on the locked upsell', () => {
    render(<SmartLinkCell release={baseRelease} locked />);

    expect(screen.getByTestId('smart-link-locked-release-1')).toHaveAttribute(
      'title',
      `Upgrade to ${PRO_NAME} to unlock this smart link`
    );
  });

  it('names the canonical paid plan on the scheduled upsell', () => {
    render(
      <SmartLinkCell
        release={{ ...baseRelease, status: 'scheduled' }}
        locked
        lockReason='scheduled'
      />
    );

    expect(screen.getByTestId('smart-link-locked-release-1')).toHaveAttribute(
      'title',
      `Smart link goes live on release day. Upgrade to ${PRO_NAME} for pre-release pages.`
    );
  });

  it('leaves the clipboard alone when the artist link cannot be resolved', async () => {
    const user = userEvent.setup();
    await navigator.clipboard.writeText('previous');
    vi.mocked(requestReleaseCopy).mockRejectedValueOnce(
      new Error('unavailable')
    );
    render(
      <TooltipProvider>
        <SmartLinkCell release={baseRelease} />
      </TooltipProvider>
    );
    await user.click(screen.getByRole('button', { name: /Copy smart link/i }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith('Unable to copy link')
    );
    expect(await navigator.clipboard.readText()).toBe('previous');
  });
});
