import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { BASE_URL } from '@/constants/domains';
import { getPublicWebsiteLinks } from '@/lib/profile/social-link-limits';
import {
  ProfileWebsiteLinks,
  WebsiteLinksContext,
} from './ProfileWebsiteLinks';

afterEach(cleanup);
describe('public website links', () => {
  it.each(['Instagram 100.0', 'TikTok 30.0'])(
    'keeps %s taps in the same webview and hides private or unwrapped links',
    userAgent => {
      const ua = vi
        .spyOn(navigator, 'userAgent', 'get')
        .mockReturnValue(userAgent);
      const link = {
        id: 'shop',
        artist_id: 'artist-b',
        platform: 'website',
        displayText: 'Boutique',
        url: `${BASE_URL}/out/w_abcdefghijklmnop`,
        clicks: 0,
        created_at: '2026-12-20',
      };
      const links = getPublicWebsiteLinks([
        link,
        { ...link, is_visible: false },
        { ...link, url: 'https://shop.example' },
      ]);
      render(
        <WebsiteLinksContext value={links}>
          <ProfileWebsiteLinks />
        </WebsiteLinksContext>
      );
      const tap = screen.getByRole('link', { name: 'Boutique' });
      expect(tap).toHaveAttribute('href', '/out/w_abcdefghijklmnop');
      expect(tap).not.toHaveAttribute('target');
      ua.mockRestore();
    }
  );
});
