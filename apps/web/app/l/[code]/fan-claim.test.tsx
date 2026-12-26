import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { DemoClientProviders } from '@/components/features/demo/DemoClientProviders';
import ClaimPage from './claim/page';
import LinkPage from './page';

vi.mock('next/headers', () => ({ headers: async () => new Headers() }));
vi.mock('@/lib/smart-link-mvp/store', () => ({
  findSmartLinkPageByCode: async (code: string) =>
    code === 'abcd2345'
      ? {
          code,
          title: 'Creep',
          artistName: 'Radiohead',
          artistCredits: [
            { name: 'Radiohead', spotifyId: '4Z8W4fKeB5YxbusRsdQVPb' },
          ],
          artistCreditsCheckedAt: new Date(),
          providers: [
            {
              key: 'spotify',
              label: 'Spotify',
              url: 'https://open.spotify.com/track/70LcF31zb1H0PyJoS1Sx1r',
            },
          ],
        }
      : null,
}));
vi.mock('@/lib/smart-link-mvp/artist-credits.server', () => ({
  loadCreditProfiles: async () =>
    new Map([
      [
        '4Z8W4fKeB5YxbusRsdQVPb',
        { profileId: 'p1', handle: 'radiohead', isClaimed: false },
      ],
    ]),
}));
vi.mock('@/lib/smart-link-mvp/claimed-release', () => ({
  claimedReleasePath: async () => null,
}));
vi.mock('@/lib/rate-limit', () => ({
  publicClickLimiter: { limit: async () => ({ success: false }) },
  allowIfRateLimitBackendDegraded: (result: unknown) => result,
}));
vi.mock('@/lib/server-analytics', () => ({ trackServerEvent: vi.fn() }));

it('lets a fan without a creator marker open Menu and reach the artist claim flow', async () => {
  const user = userEvent.setup();
  const landing = await LinkPage({
    params: Promise.resolve({ code: 'abcd2345' }),
  });
  const { rerender } = render(
    <DemoClientProviders>{landing}</DemoClientProviders>
  );
  expect(
    screen.queryByTestId('smartlink-claim-banner')
  ).not.toBeInTheDocument();
  await user.click(screen.getByRole('button', { name: 'Menu' }));
  const claim = await screen.findByRole<HTMLAnchorElement>('link', {
    name: 'Claim this page',
  });
  // jsdom does not navigate. Dispatch the clicked URL to the real claim route.
  claim.setPointerCapture = vi.fn();
  let path = '';
  document.addEventListener(
    'click',
    event => {
      if (!event.defaultPrevented && event.target === claim) {
        event.preventDefault();
        path = claim.pathname;
      }
    },
    { once: true }
  );
  await user.click(claim);
  expect(path).toBe('/l/abcd2345/claim');
  const code = path.split('/')[2] ?? '';
  rerender(await ClaimPage({ params: Promise.resolve({ code }) }));
  expect(screen.getByRole('link', { name: 'Claim' })).toHaveAttribute(
    'href',
    '/radiohead/claim'
  );
});
