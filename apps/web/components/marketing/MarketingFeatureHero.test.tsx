import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  MarketingFeatureHero,
  type MarketingFeatureHeroKind,
} from './MarketingFeatureHero';
import {
  MARKETING_FEATURE_HERO_BACKDROPS,
  MarketingFeatureHeroBackdrop,
} from './MarketingFeatureHeroBackdrop';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...props
  }: {
    href: string;
    prefetch?: boolean;
    children: React.ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

function renderHero(kind: MarketingFeatureHeroKind) {
  return render(
    <MarketingFeatureHero
      kind={kind}
      headingId='t'
      owner='apps/web/components/marketing/MarketingFeatureHero.test.tsx'
      title='DSP links'
      support='One outbound link per service.'
      primaryCta={{ href: '/start', label: 'Claim your profile' }}
      quietLink={{ href: '/product', label: 'Product' }}
      mediaTestId='media'
      footer={<p>More copy</p>}
    >
      <p>Live rows</p>
    </MarketingFeatureHero>
  );
}

describe('MarketingFeatureHero', () => {
  it.each(['phone', 'panel'] as const)(
    'sets the copy before the large %s product, as one F-layout hero',
    kind => {
      renderHero(kind);
      const hero = screen.getByTestId('marketing-section-hero');
      expect(hero).toHaveAttribute(
        'data-marketing-variant',
        'split-screenshot-right'
      );
      const root = hero.closest('[data-hero-kind]');
      expect(root).toHaveAttribute('data-hero-kind', kind);
      expect(root).toHaveAttribute('data-accent', 'ion');

      const title = within(hero).getByRole('heading', { level: 1 });
      expect(title).toHaveClass('marketing-h1-max-two-lines');
      expect(within(hero).getAllByRole('link')).toHaveLength(2);
      expect(
        within(hero).getByRole('link', { name: 'Claim your profile' })
      ).toHaveAttribute('data-primary-action', 'true');

      const media = screen.getByTestId('media');
      expect(media).toHaveTextContent('Live rows');
      expect(media.closest('.marketing-feature-hero__media')).toHaveAttribute(
        'data-hero-media',
        'media'
      );
      expect(
        title.compareDocumentPosition(media) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(screen.getByText('More copy')).toBeVisible();
    }
  );

  it('puts a panel in one frame and a phone in the device screen', () => {
    const { unmount } = renderHero('panel');
    expect(screen.getByTestId('media')).toHaveClass(
      'marketing-feature-hero__panel',
      'marketing-rounded-frame'
    );
    unmount();
    renderHero('phone');
    expect(screen.getByTestId('media')).not.toHaveClass(
      'marketing-rounded-frame'
    );
    expect(
      screen.getByTestId('media').closest('.marketing-feature-hero__phone')
    ).not.toBeNull();
  });

  it.each(['panel', 'wide'] as const)(
    'takes a ready-made primary button on the %s kind',
    kind => {
      render(
        <MarketingFeatureHero
          kind={kind}
          headingId='t'
          owner='apps/web/components/marketing/MarketingFeatureHero.test.tsx'
          title='Download'
          support='One line.'
          primaryCta={
            <button type='button' data-tracking='download_mac_dmg'>
              Download for Mac
            </button>
          }
          mediaTestId='media'
        >
          <p>App</p>
        </MarketingFeatureHero>
      );
      const hero = screen.getByTestId('marketing-section-hero');
      expect(
        within(hero).getByRole('button', { name: 'Download for Mac' })
      ).toHaveAttribute('data-tracking', 'download_mac_dmg');
      expect(within(hero).queryAllByRole('link')).toHaveLength(0);
    }
  );

  it('centres the copy over a full-width stage for the wide kind', () => {
    renderHero('wide');
    const hero = screen.getByTestId('marketing-section-hero');
    expect(hero).toHaveAttribute('data-marketing-variant', 'centered-stage');
    expect(hero.closest('[data-hero-kind]')).toBeNull();
    expect(screen.getByTestId('media')).toHaveTextContent('Live rows');
  });

  it('opens the route kind with centred words, then the link, phone and places', () => {
    render(
      <MarketingFeatureHero
        kind='route'
        headingId='t'
        owner='apps/web/components/marketing/MarketingFeatureHero.test.tsx'
        title='Send one link. Fans pick where to listen.'
        support='One address for the release.'
        primaryCta={{ href: '/start', label: 'Create a Smart Link' }}
        mediaTestId='media'
        routeLink={<p>jov.ie/l/slow-weather</p>}
        routePlaces={<p>Spotify, Apple Music, Deezer</p>}
      >
        <p>Phone</p>
      </MarketingFeatureHero>
    );
    const hero = screen.getByTestId('marketing-section-hero');
    expect(hero).toHaveAttribute('data-marketing-variant', 'centered-route');
    expect(hero.closest('[data-hero-kind]')).toHaveAttribute(
      'data-hero-kind',
      'route'
    );
    expect(hero.closest('.marketing-feature-layout')).not.toBeNull();
    const title = within(hero).getByRole('heading', { level: 1 });
    const link = screen.getByText('jov.ie/l/slow-weather');
    const phone = screen.getByTestId('media');
    const places = screen.getByText('Spotify, Apple Music, Deezer');
    expect(
      screen.queryByRole('link', { name: 'Create a Smart Link' })
    ).toBeNull();
    expect(
      title.compareDocumentPosition(link) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      link.compareDocumentPosition(phone) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      phone.compareDocumentPosition(places) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('reserves each product panel hero height, and the phone window height, before the product streams in', () => {
    const css = readFileSync(
      join(__dirname, 'MarketingFeatureHero.css'),
      'utf8'
    );
    expect(css).toContain('min-height: var(--panel-loading-height, 0px)');
    const panels = [
      ['utm-links-panel', '556px', '490px'],
      ['dsp-links-panel', '244px', '365px'],
      ['isrc-panel', '210px', '314px'],
      ['link-analytics-panel', '250px', '374px'],
      ['release-scheduling-panel', '280px', '392px'],
      ['command-palette-panel', '426px', '638px'],
    ] as const;
    const desktopAt = css.indexOf('@media (min-width: 1024px)');
    const narrowCss = desktopAt === -1 ? '' : css.slice(0, desktopAt);
    const desktop = desktopAt === -1 ? '' : css.slice(desktopAt);
    for (const [id, narrow, wide] of panels) {
      const reserved = (cssText: string, size: string) =>
        new RegExp(
          `data-hero-media="${id}"\\]\\s*\\{\\s*--panel-loading-height:\\s*${size};`
        ).test(cssText);
      expect(reserved(narrowCss, narrow), `${id} narrow reserved height`).toBe(
        true
      );
      expect(reserved(desktop, wide), `${id} desktop reserved height`).toBe(
        true
      );
    }
    expect(css).toMatch(/--feature-hero-phone-show: 30rem;/);
    expect(css).toMatch(/--feature-hero-phone-show: 45rem;/);
    expect(css).toMatch(
      /\.marketing-feature-hero__phone\s*\{\s*width: var\(--feature-hero-phone-width\);\s*height: var\(--feature-hero-phone-show\);/
    );
  });

  it('keeps the light origin fixed while the media grows, so it never counts as layout shift', () => {
    const css = readFileSync(
      join(__dirname, 'MarketingFeatureHero.css'),
      'utf8'
    );
    const rule = css.match(/\.marketing-feature-hero__light\s*\{([^}]*)\}/);
    const inset = rule?.[1].match(/inset:\s*([^;]+);/)?.[1].trim();
    expect(inset).toMatch(/^calc\(-1 \* var\(--space-\d+\)\) -25% -20%$/);
  });

  it('fits the phone window between the copy and the cookie card on phones, with a fixed one-screen hero', () => {
    const css = readFileSync(
      join(__dirname, 'MarketingFeatureHero.css'),
      'utf8'
    );
    const phones = css.match(
      /@media \(max-width: 767\.98px\) \{([\s\S]*?)\n\}/
    )?.[1];
    expect(phones).toBeDefined();
    expect(phones).toMatch(
      /__section\s*\{[^}]*height: 100svh;\s*padding-bottom: var\(--cookie-banner-h, 0px\);/
    );
    expect(phones).not.toMatch(/min-height: 100svh|max-height: 100svh/);
    expect(phones).toMatch(
      /__media\s*\{\s*flex: 0 1 var\(--feature-hero-phone-show\);\s*min-height: var\(--space-32\);/
    );
    expect(phones).toMatch(/__phone\s*\{\s*height: auto;/);
  });

  it('starts the phone below the first screen when it is too narrow or short for a useful window', () => {
    const css = readFileSync(
      join(__dirname, 'MarketingFeatureHero.css'),
      'utf8'
    );
    const tight = css.match(
      /@media \(max-width: 359\.98px\), \(max-width: 767\.98px\) and \(max-height: 700px\) \{([\s\S]*?)\n\}/
    )?.[1];
    expect(tight).toBeDefined();
    expect(tight).toMatch(
      /__section\s*\{\s*height: auto;\s*padding-bottom: 0;/
    );
    expect(tight).toMatch(/__copy\s*\{\s*min-height: calc\(\s*100svh/);
    expect(tight).toMatch(
      /__phone\s*\{\s*height: var\(--feature-hero-phone-show\);/
    );
  });

  it('sets an optional quiet note under the buttons', () => {
    render(
      <MarketingFeatureHero
        kind='phone'
        headingId='t'
        owner='apps/web/components/marketing/MarketingFeatureHero.test.tsx'
        title='Smart links'
        support='One link per release.'
        primaryCta={{ href: '/start', label: 'Create' }}
        note='Free to start.'
        mediaTestId='media'
      >
        <p>Phone</p>
      </MarketingFeatureHero>
    );
    const note = screen.getByText('Free to start.');
    expect(note.tagName).toBe('P');
    expect(note).toHaveClass('text-sm', 'text-tertiary-token');
    const cta = screen.getByRole('link', { name: 'Create' });
    expect(
      cta.compareDocumentPosition(note) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('turns a newline in the title into a space and a break shown from 360px', () => {
    render(
      <MarketingFeatureHero
        kind='phone'
        headingId='t'
        owner='apps/web/components/marketing/MarketingFeatureHero.test.tsx'
        title={'Your career.\nOne link.'}
        support='One link per release.'
        primaryCta={{ href: '/start', label: 'Create' }}
        mediaTestId='media'
      >
        <p>Phone</p>
      </MarketingFeatureHero>
    );
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent('Your career. One link.');
    const breaks = heading.querySelectorAll('br');
    expect(breaks).toHaveLength(1);
    expect(breaks[0]).toHaveClass('marketing-h1-break');
    const globals = readFileSync(
      join(__dirname, '../../app/globals.css'),
      'utf8'
    );
    expect(globals).toMatch(
      /\.marketing-h1-break \{\s*display: none;\s*\}\s*@media \(min-width: 360px\) \{\s*\.marketing-h1-break \{\s*display: inline;/
    );
  });

  it('swaps the soft light for the page picture when a backdrop is given', () => {
    const { container, unmount } = renderHero('phone');
    expect(
      container.querySelector('.marketing-feature-hero__light')
    ).not.toBeNull();
    expect(
      container.querySelector('.marketing-feature-hero__backdrop')
    ).toBeNull();
    unmount();

    render(
      <MarketingFeatureHero
        kind='phone'
        headingId='t'
        owner='apps/web/components/marketing/MarketingFeatureHero.test.tsx'
        title='Smart links'
        support='One link per release.'
        primaryCta={{ href: '/start', label: 'Create' }}
        mediaTestId='media'
        backdrop={<MarketingFeatureHeroBackdrop picture='rainy-window' />}
      >
        <p>Phone</p>
      </MarketingFeatureHero>
    );
    const backdrop = document.querySelector(
      '.marketing-feature-hero__backdrop'
    );
    expect(backdrop).toHaveAttribute('aria-hidden', 'true');
    // Inside the product's column, so on phones it stays below the words.
    expect(backdrop?.parentElement).toHaveClass(
      'marketing-feature-hero__media'
    );
    expect(backdrop?.querySelector('img')).toHaveAttribute(
      'src',
      '/img/demo-artists/ivo-lindqvist/backdrops/rainy-window.webp'
    );
    expect(document.querySelector('.marketing-feature-hero__light')).toBeNull();
  });

  it('draws the baked backdrop at the size its disc was computed for, with no CSS blur or tint', () => {
    const css = readFileSync(
      join(__dirname, 'MarketingFeatureHero.css'),
      'utf8'
    );
    const script = readFileSync(
      join(__dirname, '../../scripts/demo-artists/render-hero-backdrops.py'),
      'utf8'
    );
    expect(script).toContain('PHONE_PX = 430');
    expect(script).toContain('DISPLAY_PX = 1280');
    expect(script).toContain('DISC_PER_PHONE_WIDTH = 0.295');
    expect((1280 / 430).toFixed(4)).toBe('2.9767');
    expect(css).toMatch(
      /__backdrop img\s*\{[^}]*width: calc\(var\(--feature-hero-phone-width\) \* 2\.9767\);/
    );
    expect(css).toMatch(/--feature-hero-phone-width: 19\.875rem;/);
    expect(css).toMatch(/--feature-hero-phone-width: 26\.875rem;/);
    for (const id of MARKETING_FEATURE_HERO_BACKDROPS) {
      const file = join(
        __dirname,
        `../../public/img/demo-artists/ivo-lindqvist/backdrops/${id}.webp`
      );
      expect(existsSync(file)).toBe(true);
      expect(readFileSync(`${file}.meta.json`, 'utf8')).toContain(
        'render-hero-backdrops.py'
      );
    }
    const backdropRules = css
      .replace(/\/\*[\s\S]*?\*\//g, '')
      .split('}')
      .filter(rule => rule.includes('__backdrop'))
      .join('}');
    expect(backdropRules).not.toMatch(/filter|blur\(|mix-blend|opacity/);
    // No words over the picture: below the header from 1024px, and inside
    // the product's column below it.
    expect(css).toMatch(
      /__backdrop\s*\{\s*inset: var\(--marketing-dock-offset, 0px\) 0 0;/
    );
    expect(css).toMatch(
      /__media:has\(> \.marketing-feature-hero__backdrop\)\s*\{\s*position: static;/
    );
  });

  it('fades the phone backdrop out over the last 22%, matching the desktop mask', () => {
    const css = readFileSync(
      join(__dirname, 'MarketingFeatureHero.css'),
      'utf8'
    ).replace(/\/\*[\s\S]*?\*\//g, '');
    const phoneRule = css.match(
      /\.marketing-feature-hero__backdrop\s*\{[^}]+\}/
    )?.[0];
    expect(phoneRule).toBeTruthy();
    expect(phoneRule).toMatch(
      /linear-gradient\(\s*to bottom,\s*transparent,\s*var\(--color-accent-blue\) 20%\s*\)/
    );
    expect(phoneRule).toMatch(
      /linear-gradient\(to top, transparent, var\(--color-accent-blue\) 22%\)/
    );
    expect(phoneRule).toMatch(/mask-composite:\s*intersect/);
    expect(css).toMatch(
      /@media \(min-width: 1024px\)[\s\S]*linear-gradient\(to top, transparent, var\(--color-accent-blue\) 22%\)/
    );
  });
});
