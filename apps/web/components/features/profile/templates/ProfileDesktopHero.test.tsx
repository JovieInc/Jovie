import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import type { LegacySocialLink } from '@/types/db';
import { ProfileDesktopHero } from './ProfileDesktopHero';
import { WebsiteLinksContext } from './ProfileWebsiteLinks';

const BASE = {
  banner: null,
  portraitUrl: '/images/avatars/tim-white.jpg',
  artistName: 'Tim White',
  isVerified: true,
  profileHref: '/tim',
  subtitle: 'Take Me Over',
  socialLinks: [
    {
      id: 'instagram-1',
      platform: 'instagram',
      url: 'https://instagram.com/timwhite',
    },
  ] as LegacySocialLink[],
} as const;

describe('ProfileDesktopHero', () => {
  it('keeps a website keyboard reachable outside the social icon row', async () => {
    render(
      <WebsiteLinksContext
        value={[
          { id: 'shop', title: 'Boutique', href: '/out/w_abcdefghijklmnop' },
        ]}
      >
        <ProfileDesktopHero
          {...BASE}
          artistName='Lune aux Pins'
          portraitUrl={null}
          socialLinks={[]}
        />
      </WebsiteLinksContext>
    );
    const user = userEvent.setup();
    await user.tab();
    await user.tab();
    expect(screen.getByRole('link', { name: 'Boutique' })).toHaveFocus();
  });

  it('shows the person as a circle beside the name when there is no banner', () => {
    render(<ProfileDesktopHero {...BASE} />);
    const hero = screen.getByTestId('profile-desktop-identity');
    expect(hero).toHaveAttribute('data-hero', 'portrait');
    expect(screen.queryByTestId('profile-desktop-hero-banner')).toBeNull();
    expect(screen.getByTestId('profile-desktop-cover')).toHaveClass(
      'rounded-full',
      'size-40'
    );
    expect(screen.getByTestId('profile-header')).toHaveAttribute(
      'href',
      '/tim'
    );
    expect(
      screen.getByRole('img', { name: 'Verified Jovie Profile' })
    ).toBeInTheDocument();
  });

  it('shows a wide banner above a smaller circle', () => {
    render(
      <ProfileDesktopHero
        {...BASE}
        banner={{ url: '/banner.webp', width: 2400, height: 800 }}
      />
    );
    expect(screen.getByTestId('profile-desktop-identity')).toHaveAttribute(
      'data-hero',
      'banner'
    );
    expect(screen.getByTestId('profile-desktop-hero-banner')).toHaveAttribute(
      'aria-hidden',
      'true'
    );
    expect(screen.getByTestId('profile-desktop-cover')).toHaveClass(
      'rounded-full',
      'size-24'
    );
  });

  it('keeps the action row on one line and drops unsafe social links', () => {
    render(
      <ProfileDesktopHero
        {...BASE}
        primaryAction={<button type='button'>Listen</button>}
        socialLinks={[
          ...BASE.socialLinks,
          {
            id: 'bad',
            platform: 'tiktok',
            url: 'javascript:alert(1)',
          } as LegacySocialLink,
        ]}
      />
    );
    const row = screen.getByTestId('profile-desktop-action-row');
    expect(row).toHaveClass('flex-nowrap');
    expect(screen.getByRole('button', { name: 'Listen' })).toBeVisible();
    expect(screen.getAllByRole('link')).toHaveLength(2);
  });

  it('moves keyboard focus from the name to the social links', async () => {
    const user = userEvent.setup();
    render(<ProfileDesktopHero {...BASE} />);
    await user.tab();
    expect(screen.getByTestId('profile-header')).toHaveFocus();
    await user.tab();
    expect(screen.getByRole('link', { name: /Instagram/ })).toHaveFocus();
  });

  it('has no axe violations', async () => {
    const { container } = render(<ProfileDesktopHero {...BASE} />);
    await expectNoA11yViolations(container);
  });
});
