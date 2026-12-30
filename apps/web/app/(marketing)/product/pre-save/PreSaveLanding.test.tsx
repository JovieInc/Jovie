import { cleanup, render, screen, within } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { getClaimProfileIntent } from '@/data/marketingCtaIntents';
import { PRE_SAVE_COPY, PRE_SAVE_FIXTURE } from '@/data/preSaveCopy';
import { splitSupport } from '../ProductFeatureLanding';
import { PreSaveLanding } from './PreSaveLanding';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

const NOW = new Date('2026-10-29T12:00:00.000Z');

describe('PreSaveLanding', () => {
  beforeEach(() => {
    vi.useFakeTimers({ now: NOW });
  });

  afterEach(() => {
    cleanup();
    vi.useRealTimers();
  });

  it('renders the live countdown in the hero with the fixture release', () => {
    render(<PreSaveLanding />);

    const hero = screen.getByTestId('marketing-section-hero');
    expect(hero.tagName).toBe('SECTION');
    expect(hero).toHaveAttribute(
      'data-marketing-variant',
      'split-screenshot-right'
    );
    expect(hero).toHaveAttribute(
      'data-marketing-owner',
      'apps/web/app/(marketing)/product/pre-save/PreSaveLanding.tsx'
    );
    expect(hero.closest('[data-accent="ion"]')).not.toBeNull();
    expect(screen.getByRole('heading', { level: 1 })).toHaveTextContent(
      PRE_SAVE_COPY.headline
    );
    expect(screen.getByRole('heading', { level: 1 })).toHaveAttribute(
      'data-wrap',
      'editorial-title'
    );
    // The first sentence leads the hero; the rest follows below it.
    const support = splitSupport(PRE_SAVE_COPY.support);
    expect(within(hero).getByText(support.lead)).toBeVisible();
    if (support.rest) expect(screen.getByText(support.rest)).toBeVisible();

    const countdown = within(hero).getByTestId('pre-save-countdown');
    expect(countdown).toBeVisible();
    // The shared demo release, as its smart link page shows it on a phone.
    const panel = screen.getByTestId('pre-save-panel');
    expect(panel.closest('[data-hero-kind="phone"]')).not.toBeNull();
    expect(
      within(panel).getByText(PRE_SAVE_FIXTURE.releaseTitle)
    ).toBeVisible();
    expect(panel).toContainElement(countdown);
    // Demo release is three weeks out: days, never years.
    expect(within(countdown).getByText('21')).toBeVisible();
    expect(within(countdown).getByText('D')).toBeVisible();
    expect(within(countdown).queryByText('YR')).toBeNull();
    expect(within(countdown).queryByText('YRS')).toBeNull();

    // The page ends in one real next step (A047).
    expect(screen.getByTestId('feature-closing-cta')).toHaveAttribute(
      'href',
      getClaimProfileIntent().href
    );

    for (const link of PRE_SAVE_COPY.links) {
      expect(screen.getByRole('link', { name: link.label })).toHaveAttribute(
        'href',
        link.href
      );
    }
  });
});
