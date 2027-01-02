import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ComponentProps } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { ReleaseLandingPage } from '@/app/r/[slug]/ReleaseLandingPage';
import { DemoClientProviders } from '@/components/features/demo/DemoClientProviders';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { WEB196_RELEASE_ARGS } from './ReleaseLandingPage.stories';

vi.mock('@/lib/tracking/json-beacon', () => ({
  postJsonBeacon: vi.fn(),
}));

function renderPage(
  props: Partial<ComponentProps<typeof ReleaseLandingPage>> = {}
) {
  return render(
    <DemoClientProviders>
      <ReleaseLandingPage {...WEB196_RELEASE_ARGS} {...props} />
    </DemoClientProviders>
  );
}

describe('ReleaseLandingPage cert floors', () => {
  it('shows the actual album sequence and omits an unknown running time', () => {
    renderPage({
      release: {
        ...WEB196_RELEASE_ARGS.release,
        artworkUrl: null,
        album: {
          totalTracks: 2,
          tracks: [
            {
              title: 'Glass Coast',
              slug: 'glass',
              trackNumber: 1,
              durationMs: 252000,
            },
            {
              title: 'Kittiwake',
              slug: 'kite',
              trackNumber: 2,
              durationMs: null,
            },
          ],
        },
      },
    });
    expect(screen.getByText('Album, 2 songs')).toBeInTheDocument();
    expect(screen.getByText('4:12')).toBeInTheDocument();
    expect(screen.queryByText(/minutes/)).toBeNull();
    expect(screen.queryByTestId('smart-link-artwork')).toBeNull();
  });

  it('names the destination when there is no service choice', () => {
    renderPage({ providers: WEB196_RELEASE_ARGS.providers.slice(0, 1) });
    expect(screen.getByText(/^Opens in /)).toBeVisible();
  });

  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('has no axe violations for default, empty, and RTL frames', async () => {
    const { container, rerender } = renderPage();
    await expectNoA11yViolations(container);

    rerender(
      <DemoClientProviders>
        <ReleaseLandingPage {...WEB196_RELEASE_ARGS} providers={[]} />
      </DemoClientProviders>
    );
    await screen.findByTestId('smartlink-empty-dial');
    await expectNoA11yViolations(container);

    rerender(
      <DemoClientProviders>
        <div dir='rtl'>
          <ReleaseLandingPage {...WEB196_RELEASE_ARGS} />
        </div>
      </DemoClientProviders>
    );
    await expectNoA11yViolations(container);
  });

  it('uses the byline contrast token for featured credit separators', () => {
    renderPage({
      featuredArtists: [
        { name: 'Guest Vocalist', handle: null },
        { name: 'Guest Producer', handle: null },
      ],
    });

    for (const byline of screen.getAllByTestId('smart-link-artist-byline')) {
      const credit = within(byline);
      expect(credit.getByText('feat.')).toHaveClass('text-on-media/70');
      expect(credit.getByText('and')).toHaveClass('text-on-media/70');
    }
  });

  it('preserves the parent release context without prompting for unavailable streaming services', () => {
    renderPage({
      providers: [],
      parentRelease: { title: 'Parent Album', url: '/artist/parent-album' },
    });

    expect(screen.getByText('From Parent Album.')).toBeInTheDocument();
    expect(
      screen.queryByText(/choose a streaming service/i)
    ).not.toBeInTheDocument();
    expect(screen.getByText('No streaming links available yet.')).toBeVisible();
  });

  it('opens and closes the empty-state share dialog with the keyboard', async () => {
    const user = userEvent.setup();
    renderPage({ providers: [] });

    const share = screen.getByRole('button', { name: 'Share release' });
    expect(share).toHaveAttribute('data-slot', 'plain-button');
    expect(share).toHaveAttribute('aria-haspopup', 'dialog');
    share.focus();
    await user.keyboard('{Enter}');
    expect(
      await screen.findByRole('dialog', { name: 'Share' })
    ).toHaveAccessibleDescription('Share this release');
    await user.keyboard('{Escape}');
    expect(
      screen.queryByRole('dialog', { name: 'Share' })
    ).not.toBeInTheDocument();
    expect(share).toHaveFocus();
  });

  it('keeps the claim action in the fan menu without a banner', async () => {
    renderPage({ claimMenuHref: '/l/abcd2345/claim', initialMenuOpen: true });
    expect(
      screen.queryByTestId('smartlink-claim-banner')
    ).not.toBeInTheDocument();
    const claim = await screen.findByRole('link', { name: 'Claim this page' });
    expect(claim).toHaveAttribute('href', '/l/abcd2345/claim');
    expect(claim).toHaveClass('profile-drawer-row', 'gap-4', 'text-base');
  });

  it('dismisses the claim banner from PlainButton', async () => {
    const user = userEvent.setup();
    renderPage({
      claimMenuHref: '/l/abcd2345/claim',
      claimBanner: {
        profileId: 'profile-claim-1',
        username: WEB196_RELEASE_ARGS.artist.handle ?? 'demo',
      },
    });

    expect(screen.getByTestId('smartlink-claim-banner')).toBeInTheDocument();
    await user.click(
      screen.getByRole('button', { name: 'Dismiss Claim Profile Banner' })
    );
    expect(
      screen.queryByTestId('smartlink-claim-banner')
    ).not.toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Menu' }));
    expect(
      await screen.findByRole('link', { name: 'Claim this page' })
    ).toHaveAttribute('href', '/l/abcd2345/claim');
  });
});
