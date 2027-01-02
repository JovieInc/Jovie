import { fireEvent, render, screen, within } from '@testing-library/react';
import type { ComponentProps } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ARTIST_NOTIFICATIONS_COPY } from '@/data/artistNotificationsCopy';
import { ArtistNotificationsHero } from './ArtistNotificationsHero';
import storyMeta, { Hero } from './ArtistNotificationsHero.stories';

vi.mock('next/link', async () => {
  const { forwardRef } = await import('react');
  return {
    default: forwardRef<
      HTMLAnchorElement,
      ComponentProps<'a'> & { prefetch?: boolean }
    >(function TestLink({ prefetch, ...props }, ref) {
      return <a {...props} ref={ref} data-test-prefetch={String(prefetch)} />;
    }),
  };
});

describe('ArtistNotificationsHero', () => {
  it('waits for claim intent while retaining query destinations and public prefetch', () => {
    const hero = ARTIST_NOTIFICATIONS_COPY.hero;
    const view = render(<ArtistNotificationsHero hero={hero} />);
    const trial = screen.getByRole('link', { name: hero.primaryCtaLabel });
    expect(trial).toHaveAttribute('href', '/start');
    expect(trial).toHaveAttribute('data-test-prefetch', 'false');
    fireEvent.focus(trial);
    fireEvent.mouseEnter(trial);
    expect(trial).toHaveAttribute('href', '/start');
    expect(trial).toHaveAttribute('data-test-prefetch', 'false');

    view.rerender(
      <ArtistNotificationsHero
        hero={{ ...hero, primaryCtaHref: '/pricing?from=notifications' }}
      />
    );
    const publicAction = screen.getByRole('link', {
      name: hero.primaryCtaLabel,
    });
    expect(publicAction).toHaveAttribute('href', '/pricing?from=notifications');
    expect(publicAction).toHaveAttribute('data-test-prefetch', 'undefined');
    fireEvent.focus(publicAction);
    fireEvent.mouseEnter(publicAction);
    expect(publicAction).toHaveAttribute('data-test-prefetch', 'undefined');
  });

  it('renders the promise, one sentence and one claim action', () => {
    const { hero } = ARTIST_NOTIFICATIONS_COPY;
    render(<ArtistNotificationsHero hero={hero} />);

    expect(
      screen.getByRole('heading', { level: 1, name: hero.headline })
    ).toBeInTheDocument();
    expect(screen.getByText(hero.subhead)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: hero.primaryCtaLabel })
    ).toHaveAttribute('href', hero.primaryCtaHref);
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('shows the real sign-up sheet in the shared phone hero, never example cards', () => {
    const { container } = render(
      <ArtistNotificationsHero hero={ARTIST_NOTIFICATIONS_COPY.hero} />
    );

    const hero = screen.getByTestId('marketing-section-hero');
    expect(hero).toHaveAttribute('data-marketing-variant', 'centered-stage');
    const phone = screen.getByTestId('artist-notifications-hero-phone');
    expect(hero).toContainElement(phone);
    expect(container.querySelector('.story-phone')).not.toBeNull();
    expect(within(phone).getByRole('img')).toHaveAccessibleName(
      'Get Updates by email from Ivo Lindqvist.'
    );
    // The first-screen picture is the one that must not wait.
    expect(within(phone).getByRole('img')).not.toHaveAttribute(
      'loading',
      'lazy'
    );
    expect(screen.queryByText('Example')).toBeNull();
  });

  it('keeps the adjacent Storybook receipt bound to the production fixture', () => {
    expect(storyMeta.component).toBe(ArtistNotificationsHero);
    expect(Hero.args?.hero).toBe(ARTIST_NOTIFICATIONS_COPY.hero);
  });
});
