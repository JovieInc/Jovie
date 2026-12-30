import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import {
  MarketingFeatureBeside,
  MarketingFeatureClosing,
  MarketingFeatureOverTime,
  MarketingFeatureWide,
  MarketingRouteLink,
  MarketingRoutePlaces,
} from './MarketingFeatureSections';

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

vi.mock('next/image', () => ({
  default: ({
    src,
    alt,
    unoptimized: _unoptimized,
    ...props
  }: {
    src: string;
    alt: string;
    unoptimized?: boolean;
  }) => <img src={src} alt={alt} {...props} />,
}));

const owner = 'apps/web/components/marketing/MarketingFeatureSections.test.tsx';

describe('MarketingFeatureSections', () => {
  it('puts Beside words in columns 1 to 5 and the product in 6 to 12', () => {
    render(
      <MarketingFeatureBeside
        headingId='beside'
        owner={owner}
        title='The right Ivo Lindqvist'
        support='Pick the name Jovie found.'
      >
        <p>Name suggestion</p>
      </MarketingFeatureBeside>
    );
    const section = screen.getByTestId('marketing-section-feature-layout');
    expect(section).toHaveAttribute('data-marketing-variant', 'beside-right');
    expect(section).toHaveClass('marketing-feature-layout');
    expect(
      within(section).getByRole('heading', { name: 'The right Ivo Lindqvist' })
    ).toHaveClass('marketing-h1-max-two-lines');
    expect(screen.getByText('Name suggestion')).toBeVisible();
  });

  it('flips Beside so the product leads', () => {
    render(
      <MarketingFeatureBeside
        headingId='beside-flip'
        owner={owner}
        title='Still missing one? Paste it.'
        support='Add the service Jovie has not found.'
        flip
      >
        <p>Paste form</p>
      </MarketingFeatureBeside>
    );
    expect(
      screen.getByTestId('marketing-section-feature-layout')
    ).toHaveAttribute('data-marketing-variant', 'beside-left');
    expect(document.querySelector('.marketing-feature-beside')).toHaveAttribute(
      'data-flip',
      'true'
    );
  });

  it('joins three Over time states with thin lines, one in the accent', () => {
    render(
      <MarketingFeatureOverTime
        headingId='over-time'
        owner={owner}
        title='One link, all the way to release day'
        support='The same address from cover shown to out.'
        states={[
          { id: 'cover', label: 'Cover shown', product: <p>Cover</p> },
          { id: 'out', label: 'Out', product: <p>Out state</p> },
          { id: 'later', label: 'Later', product: <p>Later state</p> },
        ]}
        accentIndex={1}
      />
    );
    const section = screen.getByTestId('marketing-section-feature-layout');
    expect(section).toHaveAttribute('data-marketing-variant', 'over-time');
    expect(screen.getByText('Cover shown')).toBeVisible();
    expect(screen.getByText('Out')).toBeVisible();
    const joins = section.querySelectorAll(
      '.marketing-feature-over-time__join'
    );
    expect(joins).toHaveLength(2);
    expect(joins[0]).toHaveClass('marketing-feature-line--accent');
  });

  it('joins two Over time states with one line and leaves out a missing support line', () => {
    render(
      <MarketingFeatureOverTime
        headingId='over-time-two'
        owner={owner}
        title='One link, all the way to release day'
        states={[
          { id: 'cover', label: 'Cover shown', product: <p>Cover</p> },
          { id: 'out', label: 'Out', product: <p>Out state</p> },
        ]}
      />
    );
    const section = screen.getByTestId('marketing-section-feature-layout');
    const states = section.querySelector(
      '.marketing-feature-over-time__states'
    );
    expect(states).toHaveAttribute('data-count', '2');
    const joins = section.querySelectorAll(
      '.marketing-feature-over-time__join'
    );
    expect(joins).toHaveLength(1);
    expect(joins[0]).toHaveClass('marketing-feature-line--accent');
    expect(section.querySelector('.marketing-feature-lede')).toBeNull();
  });

  it('draws the route link and its places, the shown place on the accent line', () => {
    render(
      <div className='marketing-feature-layout'>
        <MarketingRouteLink address='jov.ie/slow-weather' testId='link' />
        <MarketingRoutePlaces
          label='Apps on this link'
          testId='places'
          places={[
            { id: 'spotify', label: 'Spotify', active: true },
            { id: 'apple_music', label: 'Apple Music' },
          ]}
        />
      </div>
    );
    expect(screen.getByTestId('link')).toHaveTextContent('jov.ie/slow-weather');
    const places = screen.getByRole('list', { name: 'Apps on this link' });
    const items = within(places).getAllByRole('listitem');
    expect(items.map(item => item.textContent)).toEqual([
      'Spotify',
      'Apple Music',
    ]);
    expect(items[0]).toHaveAttribute('data-active', 'true');
    expect(items[1]).not.toHaveAttribute('data-active');
    const css = readFileSync(
      join(__dirname, 'MarketingFeatureLayout.css'),
      'utf8'
    );
    expect(css).toMatch(
      /\.marketing-route-places__place\[data-active="true"\]::before \{\n {2}background: var\(--mfl-line-accent\);/
    );
  });

  it('centres Wide words over one product', () => {
    render(
      <MarketingFeatureWide
        headingId='wide'
        owner={owner}
        title='Jovie remembers their app'
        support='The next release opens where they last listened.'
      >
        <p>Remembered service</p>
      </MarketingFeatureWide>
    );
    const section = screen.getByTestId('marketing-section-feature-layout');
    expect(section).toHaveAttribute('data-marketing-variant', 'wide-under');
    const title = within(section).getByRole('heading', {
      name: 'Jovie remembers their app',
    });
    const product = screen.getByText('Remembered service');
    expect(
      title.compareDocumentPosition(product) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it('closes with the cover, the words, and one button', () => {
    render(
      <MarketingFeatureClosing
        headingId='close'
        owner={owner}
        title='Start with the releases you have.'
        primaryCta={{ href: '/start', label: 'Create a smart link' }}
        coverSrc='/img/demo-artists/ivo-lindqvist/backdrops/night-ferry.webp'
      />
    );
    const section = screen.getByTestId('marketing-section-feature-layout');
    expect(section).toHaveAttribute('data-marketing-variant', 'closing-cover');
    expect(
      within(section).getByRole('link', { name: 'Create a smart link' })
    ).toHaveAttribute('href', '/start');
    expect(section.querySelector('img')).toHaveAttribute(
      'src',
      '/img/demo-artists/ivo-lindqvist/backdrops/night-ferry.webp'
    );
  });

  it('keeps the feature grid, type, space and lines on the opted-in layout only', () => {
    const css = readFileSync(
      join(__dirname, 'MarketingFeatureLayout.css'),
      'utf8'
    );
    expect(css).toMatch(
      /grid-template-columns: repeat\(12, minmax\(0, 1fr\)\)/
    );
    expect(css).toMatch(/--mfl-col-gap: var\(--space-6\)/);
    expect(css).toMatch(/--mfl-display: 3\.5rem/);
    expect(css).toMatch(/--mfl-section: 2\.5rem/);
    expect(css).toMatch(/--mfl-lede: 1\.125rem/);
    expect(css).toMatch(/--mfl-meta: 0\.875rem/);
    expect(css).toMatch(/--mfl-section-space: var\(--space-32\)/);
    expect(css).toMatch(
      /--mfl-words-to-product: calc\(var\(--space-16\) \+ var\(--space-2\)\)/
    );
    expect(css).toMatch(/--mfl-line: 1\.5px/);
    expect(css).toMatch(/--mfl-line-quiet: rgb\(255 255 255 \/ 0\.33\)/);
    expect(css).toMatch(/--mfl-display: 2\.375rem/);
    expect(css).toMatch(/--mfl-section: 1\.875rem/);
    expect(css).toMatch(/--mfl-lede: 1rem/);
    expect(css).toMatch(/--mfl-section-space: var\(--space-24\)/);
    expect(css).toMatch(/font-family: var\(--font-display\)/);
  });
});
