import { readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

import { render, screen } from '@testing-library/react';
import { describe, expect, it } from 'vitest';

import { NotFoundPageContent } from '@/components/site/NotFoundPageContent';
import { APP_ROUTES } from '@/constants/routes';

const appRoot = join(dirname(fileURLToPath(import.meta.url)), '../../../..');
const componentPath = join(appRoot, 'components/site/NotFoundPageContent.tsx');
const rootRoutePath = join(appRoot, 'app/not-found.tsx');
const marketingLayoutPath = join(appRoot, 'app/(marketing)/layout.tsx');
const marketingRoutePath = join(appRoot, 'app/(marketing)/not-found.tsx');

const hashMark = String.fromCharCode(35);
const hardcodedHashColorPattern = new RegExp(`${hashMark}[\\da-fA-F]{3,8}\\b`);
const rawVisualUtilityPattern =
  /\b(?:bg|border|text|ring|shadow|outline|rounded|h|w|max-w|min-h|min-w|tracking|leading|px|py|pt|pb)-\[/;

describe('NotFoundPageContent', () => {
  it('renders profile miss copy with a profile discovery link', () => {
    render(<NotFoundPageContent variant='profile-miss' surface='profile' />);

    expect(
      screen.getByRole('heading', { name: 'Profile not found' })
    ).toBeInTheDocument();
    expect(screen.getByText("This profile doesn't exist.")).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go home' })).toHaveAttribute(
      'href',
      APP_ROUTES.HOME
    );
    expect(
      screen.getByRole('link', { name: 'Explore profiles' })
    ).toHaveAttribute('href', APP_ROUTES.ARTIST_PROFILES);
  });

  it('renders generic copy with only the home action', () => {
    render(<NotFoundPageContent variant='generic' surface='root' />);

    expect(
      screen.getByRole('heading', { name: "We can't find that page." })
    ).toBeInTheDocument();
    expect(
      screen.getByText(
        'The link may be broken or the page may have been removed.'
      )
    ).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Go home' })).toBeInTheDocument();
    expect(
      screen.queryByRole('link', { name: 'Explore profiles' })
    ).not.toBeInTheDocument();
    expect(screen.getAllByRole('link')).toHaveLength(1);
  });

  it('keeps the root and profile surfaces on their distinct code treatments', () => {
    const { container, unmount } = render(
      <NotFoundPageContent variant='generic' surface='root' />
    );

    expect(
      container.querySelector('.system-b-root-not-found-code-wrap')
    ).toBeInTheDocument();
    expect(
      container.querySelector('.system-b-root-not-found-code')
    ).toHaveAttribute('aria-hidden', 'true');

    unmount();
    render(<NotFoundPageContent variant='generic' surface='profile' />);

    expect(
      document.querySelector('.system-b-public-profile-not-found-code-wrap')
    ).not.toBeInTheDocument();
    expect(
      document.querySelector('.system-b-public-profile-not-found-code')
    ).toHaveTextContent('404');
  });

  it('does not render numeric link IDs or debug dumps', () => {
    const { container } = render(
      <NotFoundPageContent variant='profile-miss' surface='profile' />
    );

    expect(container.textContent).not.toMatch(/\b\d{6,}\b/);
  });

  it('keeps shared not-found CTA primitives free of route-local token drift', async () => {
    const source = await readFile(componentPath, 'utf8');

    expect(source).not.toMatch(hardcodedHashColorPattern);
    expect(source).not.toMatch(rawVisualUtilityPattern);
    expect(source).toContain('`${prefix}-actions`');
    expect(source).toContain('line-clamp-2');
    expect(source).toContain('`${prefix}-action-secondary`');
    expect(source).not.toContain('style={{');
  });

  it('keeps root and marketing 404s on their canonical public shells', async () => {
    const [rootRoute, marketingLayout, marketingRoute] = await Promise.all([
      readFile(rootRoutePath, 'utf8'),
      readFile(marketingLayoutPath, 'utf8'),
      readFile(marketingRoutePath, 'utf8'),
    ]);

    // One 404 design in one frame: the canonical marketing header, the
    // shared column and the canonical footer (prod page reviewer, 2026-11-29).
    expect(rootRoute).toContain('canonicalMarketingHeader');
    expect(rootRoute).not.toContain("variant='minimal'");
    expect(rootRoute).toContain('NOT_FOUND_METADATA');
    expect(rootRoute).toContain(
      "<NotFoundPageContent variant='generic' surface='root' />"
    );
    expect(marketingRoute).toContain('MarketingContainer');
    expect(marketingRoute).toContain(
      "<NotFoundPageContent variant='generic' surface='root' />"
    );
    expect(marketingRoute).not.toContain('system-b-marketing-not-found');
    expect(marketingLayout).toContain('<PublicPageShell');
    expect(marketingLayout).toContain('canonicalMarketingHeader');
  });
});
