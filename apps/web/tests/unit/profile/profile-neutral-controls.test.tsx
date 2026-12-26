import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { DemoTimWhiteProfileSurface } from '@/features/demo/DemoTimWhiteProfileSurface';
import { HomeProfileShowcase } from '@/features/home/HomeProfileShowcase';
import * as preview from '@/features/home/homepage-profile-preview-fixture';
import { getDemoProfileAdmissionArtist } from '@/features/profile/fixtures/demo-profile-admission-fixture';
import { ProfileCompactTemplate } from '@/features/profile/templates/ProfileCompactTemplate';

vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useSearchParams: () => new URLSearchParams('state=more-menu'),
  usePathname: () => '/ivo',
  useRouter: () => ({ push: vi.fn(), replace: vi.fn(), prefetch: vi.fn() }),
}));

describe.each(['profile', 'home', 'demo'] as const)(
  '%s control colors',
  surface => {
    afterEach(() => {
      vi.restoreAllMocks();
      vi.unstubAllGlobals();
    });

    it.each(['#d3834e', '#2468cb'])(
      'inherits the neutral palette and standard focus ring with portrait %s',
      primaryHex => {
        vi.stubGlobal(
          'fetch',
          vi.fn().mockRejectedValue(new TypeError('offline'))
        );
        const artist = getDemoProfileAdmissionArtist();
        const sourceUrl = `/portraits/${primaryHex.slice(1)}.jpg`;
        artist.image_url = sourceUrl;
        artist.theme = { profileAccent: { version: 1, primaryHex, sourceUrl } };
        vi.spyOn(
          preview,
          'HOMEPAGE_PROFILE_PREVIEW_ARTIST',
          'get'
        ).mockReturnValue(artist);
        const client = new QueryClient({
          defaultOptions: { queries: { retry: false } },
        });
        const surfaces = {
          profile: (
            <ProfileCompactTemplate
              mode='profile'
              artist={artist}
              socialLinks={[]}
              contacts={[]}
            />
          ),
          home: (
            <HomeProfileShowcase stateId='more-menu' overlayMode='hidden' />
          ),
          demo: <DemoTimWhiteProfileSurface />,
        };
        const { container } = render(
          <QueryClientProvider client={client}>
            {surfaces[surface]}
          </QueryClientProvider>
        );
        const root = container.querySelector<HTMLElement>(
          '[data-testid="public-profile-layout-shell"], .homepage-showcase-surface'
        );
        expect(root).toBeInTheDocument();
        expect(root?.style.cssText).not.toMatch(
          /--(?:profile-|color-focus-ring)/
        );
        if (surface === 'profile') {
          expect(
            root?.querySelector(
              '[data-testid="profile-top-chrome"] [aria-label="Menu"]'
            )
          ).toHaveClass('bg-transparent', 'border-transparent', 'shadow-none');
        }
      }
    );
  }
);
