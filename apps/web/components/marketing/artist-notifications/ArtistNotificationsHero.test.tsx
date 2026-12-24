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
  it('waits for notification trial intent while retaining query destinations and public prefetch', () => {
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

  it('renders the promise, one sentence, the claim action and one quiet link', () => {
    const { hero } = ARTIST_NOTIFICATIONS_COPY;
    render(<ArtistNotificationsHero hero={hero} />);

    expect(
      screen.getByRole('heading', { level: 1, name: hero.headline })
    ).toBeInTheDocument();
    expect(screen.getByText(hero.subhead)).toBeInTheDocument();
    expect(
      screen.getByRole('link', { name: hero.primaryCtaLabel })
    ).toHaveAttribute('href', hero.primaryCtaHref);
    expect(
      screen.getByRole('link', { name: hero.quietLinkLabel })
    ).toHaveAttribute('href', '#how-it-works');
  });

  it('shows the real sign-up sheet in the shared phone hero, never example cards', () => {
    const { container } = render(
      <ArtistNotificationsHero hero={ARTIST_NOTIFICATIONS_COPY.hero} />
    );

    const hero = screen.getByTestId('marketing-section-hero');
    expect(hero).toHaveAttribute(
      'data-marketing-variant',
      'split-screenshot-right'
    );
    expect(container.querySelector('[data-hero-kind="phone"]')).not.toBeNull();
    const phone = screen.getByTestId('artist-notifications-hero-phone');
    expect(within(phone).getByRole('img')).toHaveAccessibleName(
      /Get updates open/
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
