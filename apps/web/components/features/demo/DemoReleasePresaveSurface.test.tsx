import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { ReactNode } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { getClaimProfileIntent } from '@/data/marketingCtaIntents';
import type { ShareContext } from '@/lib/share/types';

vi.mock('next/image', () => ({
  default: (props: { readonly alt: string; readonly className?: string }) => (
    <img alt={props.alt} className={props.className} />
  ),
}));

vi.mock('./DemoClientProviders', () => ({
  DemoClientProviders: ({ children }: { readonly children: ReactNode }) => (
    <>{children}</>
  ),
}));

vi.mock('@/features/profile/ProfileDrawerShell', () => ({
  ProfileDrawerShell: ({
    open,
    title,
    children,
  }: {
    readonly open: boolean;
    readonly title: string;
    readonly children: ReactNode;
  }) =>
    open ? (
      <section role='dialog' aria-label={title}>
        {children}
      </section>
    ) : null,
}));

vi.mock('@/features/share/PublicShareMenu', () => ({
  PublicShareActionList: ({ context }: { readonly context: ShareContext }) => (
    <p>{context.canonicalUrl}</p>
  ),
}));

import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { DemoReleasePresaveSurface } from './DemoReleasePresaveSurface';

describe('DemoReleasePresaveSurface', () => {
  it('renders the title and artist below clean square art', () => {
    render(<DemoReleasePresaveSurface />);

    const art = screen.getByTestId('smart-link-artwork');
    const title = screen.getByRole('heading', { name: 'The Deep End' });
    const artist = screen.getByRole('link', {
      name: 'Cosmic Gate & Tim White',
    });

    expect(title.tagName).toBe('H1');
    expect(title.className).toContain('text-2xl');
    expect(title.className).not.toContain('text-shadow');
    expect(artist.className).not.toContain('text-shadow');
    expect(art).not.toContainElement(title);
    expect(art).not.toContainElement(artist);
    expect(art.textContent).toBe('');
    const badge = screen.getByText('Out now');
    expect(badge).toBeInTheDocument();
    expect(badge.className).toContain('border-on-media/10');
    expect(badge.className).not.toContain('border-white');
    expect(badge.className).not.toContain('uppercase');
    expect(
      screen.getByRole('link', { name: /Made with Jovie/i })
    ).toHaveAttribute(
      'href',
      `${getClaimProfileIntent().href}&utm_source=via_jovie&utm_medium=footer&utm_campaign=via-jovie-footer`
    );
  });

  it('opens the listen link and stays axe-clean', async () => {
    const user = userEvent.setup();
    const { container } = render(<DemoReleasePresaveSurface />);
    const listen = screen.getByRole('link', { name: /Listen Everywhere/i });
    const onClick = vi.fn((event: Event) => event.preventDefault());
    listen.addEventListener('click', onClick);

    await user.click(listen);

    expect(onClick).toHaveBeenCalledTimes(1);
    expect(listen).toHaveAttribute(
      'href',
      'https://cosmicgate.choons.at/thedeepend'
    );
    expect(listen).toHaveAttribute('target', '_blank');
    expect(listen).toHaveAttribute('rel', 'noopener noreferrer');
    await expectNoA11yViolations(container);
  });

  it('offers only real services and changes the destination with keyboard selection', async () => {
    const user = userEvent.setup();
    render(<DemoReleasePresaveSurface />);

    const picker = screen.getByRole('listbox', {
      name: 'Choose a streaming service',
    });
    expect(
      within(picker)
        .getAllByRole('option')
        .map(option => option.textContent)
    ).toEqual(['Apple Music', 'SoundCloud']);
    expect(
      screen.getByRole('link', { name: 'Stream Now with Apple Music' })
    ).toHaveAttribute(
      'href',
      'https://music.apple.com/ie/album/the-deep-end-single/1207348536'
    );

    picker.focus();
    await user.keyboard('{ArrowDown}');

    const soundCloud = await screen.findByRole('link', {
      name: 'Stream Now with SoundCloud',
    });
    expect(soundCloud).toHaveAttribute(
      'href',
      'https://soundcloud.com/blackholerecordings/cosmic-gate-tim-white-the-deep-end-asot799'
    );
    expect(soundCloud).toHaveAttribute('target', '_blank');
    expect(picker).toHaveFocus();
    expect(
      within(picker).getByRole('option', { name: 'SoundCloud', selected: true })
    ).toBeInTheDocument();
  });

  it('opens the share drawer with the canonical release URL', async () => {
    const user = userEvent.setup();
    render(<DemoReleasePresaveSurface />);

    await user.click(screen.getByRole('button', { name: 'Menu' }));
    await user.click(
      within(screen.getByRole('dialog', { name: 'Menu' })).getByRole('button', {
        name: 'Share',
      })
    );

    expect(
      screen.queryByRole('dialog', { name: 'Menu' })
    ).not.toBeInTheDocument();
    expect(
      within(screen.getByRole('dialog', { name: 'Share' })).getByText(
        'https://jov.ie/timwhite/the-deep-end'
      )
    ).toBeInTheDocument();
  });
});
