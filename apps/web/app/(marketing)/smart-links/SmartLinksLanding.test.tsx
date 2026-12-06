import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fireEvent, render, screen } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { MARKETING_SAFE_RELEASE_TITLES } from '@/data/marketing/marketingSafeReleases';
import { getMarketingPageContractForPathname } from '@/data/marketing/pageContracts';
import {
  getSmartLinkCreateIntent,
  SMART_LINK_CREATE_STARTER_PROMPT,
} from '@/data/marketingCtaIntents';
import { resolveStartEntryHandoff } from '@/lib/onboarding/start-entry-handoff';
import { SmartLinksLanding } from './SmartLinksLanding';
import { SMART_LINKS_DEMO_RELEASES } from './smartLinksDemoReleases';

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
    // Copy and demo share one optical centre line: no top-left text block
    // over dead space (Tim, 2026-10-29). The demo's height is fixed (square
    // art + min-h dial), so centring cannot shift on release switches.
    expect(demo.parentElement).toHaveClass('items-center');
    // The real SmartLinkShell renders inside a code-built device (no capture),
    // embedded so it neither owns the viewport nor adds a second main landmark.
    const device = screen.getByRole('figure', {
      name: 'Smart Link for Take Me Over by Tim White',
    });
    expect(device).toContainElement(
      screen.getByRole('img', { name: 'Take Me Over cover art' })
    );
    expect(device).toContainElement(screen.getByTestId('smart-link-artwork'));
    expect(device.querySelector('.profile-viewport--embedded')).not.toBeNull();
    expect(device.querySelector('main')).toBeNull();
    expect(screen.getByTestId('action-dial').querySelector('div')).toHaveClass(
      'min-h-53'
    );
    expect(
      screen.getByRole('link', { name: 'Open the live example' })
    ).toHaveAttribute('href', '/tim/take-me-over?noredirect=1');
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
      screen.getByRole('img', { name: 'The Deep End cover art' })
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
    ).toHaveAttribute('href', '/tim/the-deep-end?noredirect=1');
  });

  it('shows only marketing-safe releases, leading with Take Me Over', () => {
    expect(SMART_LINKS_DEMO_RELEASES[0]?.title).toBe('Take Me Over');
    for (const release of SMART_LINKS_DEMO_RELEASES) {
      expect(MARKETING_SAFE_RELEASE_TITLES).toContain(release.title);
    }

    // Rendered too: every release title the hero can show, across the
    // switch, is on the allowlist.
    render(<SmartLinksLanding />);
    const seen = new Set<string>();
    const switchButton = () => screen.getByRole('button', { name: /release/ });
    for (let step = 0; step < SMART_LINKS_DEMO_RELEASES.length; step += 1) {
      const art = screen.getByTestId('smart-link-artwork').querySelector('img');
      seen.add((art?.getAttribute('alt') ?? '').replace(/ cover art$/, ''));
      fireEvent.click(switchButton());
    }
    expect([...seen].sort()).toEqual(
      SMART_LINKS_DEMO_RELEASES.map(release => release.title).sort()
    );
    for (const title of seen) {
      expect(MARKETING_SAFE_RELEASE_TITLES).toContain(title);
    }
  });

  it('reads hero release data from a server-safe module, never from the client demo', () => {
    // A server component that imports a value from a 'use client' module gets
    // a client reference, not the data: the page 500s in Next while jsdom
    // still passes. Keep shared hero data in the plain data module.
    const read = (file: string) =>
      readFileSync(
        join(process.cwd(), 'app/(marketing)/smart-links', file),
        'utf8'
      );
    expect(read('smartLinksDemoReleases.ts')).not.toMatch(/['"]use client['"]/);
    const landing = read('SmartLinksLanding.tsx');
    expect(landing).not.toMatch(/['"]use client['"]/);
    expect(landing).toMatch(
      /import \{ SmartLinksDemo \} from '\.\/SmartLinksDemo';/
    );
    expect(read('SmartLinksDemo.tsx')).not.toMatch(/^export const /m);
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
