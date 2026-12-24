import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { getMarketingPageContractForPathname } from '@/data/marketing/pageContracts';
import {
  getSmartLinkCreateIntent,
  SMART_LINK_CREATE_STARTER_PROMPT,
} from '@/data/marketingCtaIntents';
import { resolveStartEntryHandoff } from '@/lib/onboarding/start-entry-handoff';
import { SmartLinksLanding } from './SmartLinksLanding';

vi.mock('next/image', () => ({
  default: (props: { readonly alt: string; readonly src: string }) => (
    <img alt={props.alt} src={props.src} />
  ),
}));

describe('SmartLinksLanding', () => {
  beforeEach(() => {
    // Reduced motion snaps the dial instantly, so these flows are deterministic.
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('reduce'),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
  });

  it('presents the real link, the three-step journey, and a choice that follows the next release', () => {
    render(<SmartLinksLanding />);
    expect(
      screen.getByRole('heading', {
        level: 1,
        name: 'Share your work with one link.',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByText('One link for your release, wherever listeners stream.')
    ).toBeVisible();
    const demo = screen.getByTestId('smart-links-demo');
    // Centred hero over one stage (JOV-17951): the live release card sits
    // centred on the stage below the copy, never beside it.
    const hero = screen.getByTestId('marketing-section-hero');
    expect(hero).toHaveAttribute('data-marketing-variant', 'centered-stage');
    expect(screen.getByTestId('smart-links-stage')).toContainElement(demo);
    expect(
      screen
        .getByTestId('smart-links-stage')
        .closest('.marketing-product-stage')
    ).toHaveAttribute('data-stage-subject', 'phone');
    expect(demo).toHaveClass('mx-auto');
    // The first cover shown carries no face.
    const art = screen.getByRole('img', { name: 'The Deep End cover art' });
    expect(art.parentElement).toHaveClass(
      'relative',
      'aspect-square',
      'max-w-62',
      'overflow-hidden'
    );
    expect(screen.getByTestId('action-dial').querySelector('div')).toHaveClass(
      'min-h-53'
    );
    expect(
      screen.getByRole('link', { name: 'Open the live example' })
    ).toHaveAttribute('href', '/tim/never-say-a-word?noredirect=1');
    expect(
      screen.getByRole('heading', { name: 'Choose an app once' })
    ).toBeInTheDocument();

    fireEvent.click(screen.getByRole('option', { name: 'Apple Music' }));
    expect(
      screen.getByRole('link', {
        name: 'Open live Smart Link with Apple Music',
      })
    ).toBeInTheDocument();
    fireEvent.click(
      screen.getByRole('button', { name: 'See the next release →' })
    );
    expect(
      screen.getByRole('img', { name: 'Never Say A Word cover art' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', {
        name: 'Open live Smart Link with Apple Music',
      })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('link', {
        name: 'Open live Smart Link with Apple Music',
      })
    ).toHaveAttribute('href', '/tim/never-say-a-word?noredirect=1');
  });

  it('keeps header, hero, and footer Create CTAs on one truthful /start starter', () => {
    const create = getSmartLinkCreateIntent();
    const header = getMarketingPageContractForPathname(
      APP_ROUTES.SMART_LINKS
    )?.primaryCta;
    expect(header).toEqual({ href: create.href, label: create.label });

    render(<SmartLinksLanding />);
    const links = screen.getAllByRole('link', { name: create.label });
    expect(links).toHaveLength(2);
    for (const link of links) {
      expect(link).toHaveAttribute('href', create.href);
    }

    const parsed = new URL(create.href, 'https://jov.ie');
    expect(parsed.pathname).toBe(APP_ROUTES.START);
    expect(parsed.searchParams.get('intent')).toBeNull();
    expect(parsed.searchParams.get('source')).toBe('smart-links');
    expect(parsed.searchParams.get('starter_prompt')).toBe(
      SMART_LINK_CREATE_STARTER_PROMPT
    );
    expect(
      resolveStartEntryHandoff(Object.fromEntries(parsed.searchParams))
    ).toEqual({
      kind: 'prompt',
      prompt: SMART_LINK_CREATE_STARTER_PROMPT,
    });
  });
});
