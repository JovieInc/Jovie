import { fireEvent, render, screen, within } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { getMarketingPageContractForPathname } from '@/data/marketing/pageContracts';
import { SMART_LINKS_DRAFT_COPY } from '@/data/marketing/smartLinksPageCopy';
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

  it('routes the release link through the real dial to the app the visitor picks, and the choice follows the next release', () => {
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
    // Route opening of the shared feature hero (JOV-17951): the release
    // address, the live dial in one phone, then the services it can open.
    const hero = screen.getByTestId('marketing-section-hero');
    expect(hero).toHaveAttribute('data-marketing-variant', 'centered-route');
    const phone = screen.getByTestId('smart-links-stage');
    expect(phone).toContainElement(demo);
    expect(phone.closest('[data-hero-kind="route"]')).not.toBeNull();
    expect(screen.getByTestId('smart-links-route-source')).toHaveTextContent(
      'jov.ie/artist/slow-weather'
    );
    const places = screen.getByRole('list', {
      name: 'Apps on this link',
    });
    const activePlace = () =>
      places.querySelector('[data-active="true"]')?.textContent;
    expect(activePlace()).toBe('Spotify');
    expect(demo).toHaveClass('mx-auto');
    // The stage is the only frame: no card nested inside it.
    expect(demo).not.toHaveClass('border', 'shadow-card-elevated');
    // The shared demo release leads: a procedural cover, no face, no text.
    const art = screen.getByRole('img', { name: 'Slow Weather cover art' });
    expect(art.parentElement).toHaveClass(
      'relative',
      'aspect-square',
      'max-w-62',
      'overflow-hidden'
    );
    expect(
      within(demo).getByTestId('action-dial').querySelector('div')
    ).toHaveClass('min-h-53');
    // The route opening carries no buttons; the dial opens the live example.
    expect(
      screen.getByRole('link', { name: 'Open live Smart Link with Spotify' })
    ).toHaveAttribute('href', '/tim/never-say-a-word?noredirect=1');
    for (const name of [
      'One link, all the way to release day.',
      'Jovie remembers their app.',
      'Every release gets its own link.',
    ]) {
      expect(
        screen.getByRole('heading', { level: 2, name })
      ).toBeInTheDocument();
    }

    fireEvent.click(screen.getByRole('option', { name: 'Apple Music' }));
    // The route's accent path follows the dial.
    expect(activePlace()).toBe('Apple Music');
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
    // One release only: no toggle between demo releases.
    expect(
      screen.queryByRole('button', { name: /next release/i })
    ).not.toBeInTheDocument();
  });

  it('keeps the header and closing Create CTAs on one truthful /start starter', () => {
    const create = getSmartLinkCreateIntent();
    const header = getMarketingPageContractForPathname(
      APP_ROUTES.SMART_LINKS
    )?.primaryCta;
    expect(header).toEqual({ href: create.href, label: create.label });

    render(<SmartLinksLanding />);
    const closing = screen
      .getByRole('heading', { level: 2, name: 'Create a smart link.' })
      .closest('section');
    expect(closing).toHaveAttribute('data-marketing-variant', 'closing-cover');
    const links = screen.getAllByRole('link', { name: create.label });
    expect(links).toHaveLength(1);
    expect(closing).toContainElement(links[0] ?? null);
    expect(links[0]).toHaveAttribute('href', create.href);
    expect(closing?.querySelector('img')).toHaveAttribute(
      'src',
      '/img/demo-artists/ivo-lindqvist/backdrops/rainy-window.webp'
    );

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

  it('keeps every draft line off the live page and shows them only in review', () => {
    const drafts = [
      SMART_LINKS_DRAFT_COPY.hero.title,
      'Spotify, Apple Music, YouTube Music and more.',
      SMART_LINKS_DRAFT_COPY.overTimeSupport,
      SMART_LINKS_DRAFT_COPY.signUp.title,
      SMART_LINKS_DRAFT_COPY.signUp.support,
      SMART_LINKS_DRAFT_COPY.remembersSupport,
      SMART_LINKS_DRAFT_COPY.everyReleaseSupport,
      SMART_LINKS_DRAFT_COPY.closing.title,
    ];
    const live = render(<SmartLinksLanding />);
    for (const line of drafts) {
      expect(screen.queryByText(line)).not.toBeInTheDocument();
    }
    expect(screen.queryByTestId('smart-links-sign-up')).not.toBeInTheDocument();
    live.unmount();

    render(<SmartLinksLanding drafts />);
    for (const line of drafts) {
      expect(screen.getByText(line)).toBeInTheDocument();
    }
    expect(screen.getByTestId('smart-links-sign-up')).toBeInTheDocument();
  });

  it('shows release day, the remembered app and the library as product shots', () => {
    render(<SmartLinksLanding />);
    const releaseDay = screen
      .getByRole('heading', {
        level: 2,
        name: 'One link, all the way to release day.',
      })
      .closest('section');
    expect(releaseDay).toHaveAttribute('data-marketing-variant', 'over-time');
    expect(
      [...(releaseDay?.querySelectorAll('figcaption') ?? [])].map(
        caption => caption.textContent
      )
    ).toEqual(['Cover shown', 'Out']);
    for (const id of [
      'smart-links-cover-shown',
      'smart-links-out',
      'smart-links-remembers',
      'smart-links-every-release',
    ]) {
      const picture = screen.getByTestId(id);
      expect(picture.querySelector('img')?.getAttribute('src')).toMatch(
        new RegExp(`^/product-shots/${id}\\.webp\\?v=`)
      );
      expect(picture.querySelector('img')?.getAttribute('alt')).not.toBe('');
    }
  });
});
