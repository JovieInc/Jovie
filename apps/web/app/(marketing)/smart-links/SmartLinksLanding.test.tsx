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

function backdropSrc() {
  return document
    .querySelector('.marketing-feature-hero__backdrop img')
    ?.getAttribute('src');
}

describe('SmartLinksLanding', () => {
  beforeEach(() => {
    // Reduced motion snaps the dial instantly, so these flows are deterministic.
    vi.stubGlobal('matchMedia', (query: string) => ({
      matches: query.includes('reduce'),
      addEventListener: vi.fn(),
      removeEventListener: vi.fn(),
    }));
  });

  it('starts the next visit on the first release again', () => {
    const first = render(<SmartLinksLanding />);
    fireEvent.click(
      screen.getByRole('button', { name: 'See the next release →' })
    );
    expect(backdropSrc()).toContain('night-ferry');
    first.unmount();
    render(<SmartLinksLanding />);
    expect(backdropSrc()).toContain('rainy-window');
    expect(
      screen.getByRole('img', { name: 'Slow Weather cover art' })
    ).toBeInTheDocument();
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
    // Phone kind of the feature hero (JOV-17951): the live release dial sits
    // in one phone beside the copy.
    const hero = screen.getByTestId('marketing-section-hero');
    expect(hero).toHaveAttribute(
      'data-marketing-variant',
      'split-screenshot-right'
    );
    const phone = screen.getByTestId('smart-links-stage');
    expect(phone).toContainElement(demo);
    expect(phone.closest('[data-hero-kind="phone"]')).not.toBeNull();
    expect(demo).toHaveClass('mx-auto');
    // The stage is the only frame: no card nested inside it.
    expect(demo).not.toHaveClass('border', 'shadow-card-elevated');
    // The shared demo release leads: a procedural cover, no face, no text.
    const art = screen.getByRole('img', { name: 'Slow Weather cover art' });
    expect(backdropSrc()).toBe(
      '/img/demo-artists/ivo-lindqvist/backdrops/rainy-window.webp'
    );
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
      screen.getByRole('img', { name: 'Night Ferry cover art' })
    ).toBeInTheDocument();
    // The blurred picture behind the phone follows the release it shows.
    expect(backdropSrc()).toBe(
      '/img/demo-artists/ivo-lindqvist/backdrops/night-ferry.webp'
    );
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
