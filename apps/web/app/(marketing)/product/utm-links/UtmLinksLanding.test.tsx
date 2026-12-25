import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import {
  MENU_ITEM_COMPACT,
  subMenuContentClasses,
} from '@jovie/ui/lib/dropdown-styles';
import { render, screen, within } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { UTM_LINKS_COPY } from '@/data/utmLinksCopy';
import { splitSupport } from '../ProductFeatureLanding';
import { getShareMenuPreview } from './share-menu-preview';
import {
  SHARE_MENU_WRAPPER_CLASSES,
  wrapperClassesFromTokens,
} from './static-menu-classes';
import { UtmLinksLanding } from './UtmLinksLanding';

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

describe('UtmLinksLanding', () => {
  it('shows the Work Share menu open on the demo release in the hero', () => {
    render(<UtmLinksLanding />);

    const hero = screen.getByTestId('marketing-section-hero');
    expect(hero.tagName).toBe('SECTION');
    expect(hero).toHaveAttribute(
      'data-marketing-variant',
      'split-screenshot-right'
    );
    expect(hero).toHaveAttribute(
      'data-marketing-owner',
      'apps/web/app/(marketing)/product/utm-links/UtmLinksLanding.tsx'
    );
    expect(hero.closest('[data-accent="ion"]')).not.toBeNull();
    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent(UTM_LINKS_COPY.headline);
    // The feature hero H1 is written to two lines and bounded there.
    expect(heading).toHaveClass('marketing-h1-max-two-lines');
    // The first sentence leads the hero; the rest follows below it.
    const support = splitSupport(UTM_LINKS_COPY.support);
    expect(within(hero).getByText(support.lead)).toBeVisible();
    if (support.rest) expect(screen.getByText(support.rest)).toBeVisible();

    const showcase = within(hero).getByTestId('share-menu-showcase');
    expect(within(showcase).getByText('Slow Weather')).toBeVisible();
    const menus = within(showcase).getAllByRole('list');
    expect(menus.map(menu => menu.getAttribute('aria-label'))).toEqual([
      'Share',
      'Smart Link',
      'Instagram',
    ]);
    const columns = getShareMenuPreview();
    menus.forEach((menu, index) => {
      expect(
        within(menu)
          .getAllByRole('listitem')
          .map(row => row.textContent)
      ).toEqual(columns[index]?.rows.map(row => row.label));
    });
    expect(
      within(showcase)
        .getAllByRole('listitem')
        .filter(row => row.hasAttribute('data-highlighted'))
        .map(row => row.textContent)
    ).toEqual(['Smart Link', 'Instagram', 'Story']);

    // Rows wear the app's compact menu row token through the menu, the
    // open path its highlighted state, so the picture cannot drift from the
    // live menu.
    expect(menus[0]?.parentElement?.className).toContain(
      SHARE_MENU_WRAPPER_CLASSES
    );
    expect(SHARE_MENU_WRAPPER_CLASSES).toBe(
      wrapperClassesFromTokens(subMenuContentClasses, MENU_ITEM_COMPACT)
    );
    expect(SHARE_MENU_WRAPPER_CLASSES).toContain(
      '*:*:data-highlighted:bg-surface-hover'
    );

    // A picture of the menu: nothing on it navigates or copies.
    expect(within(showcase).queryAllByRole('link')).toEqual([]);
    expect(within(showcase).queryAllByRole('button')).toEqual([]);

    const panel = screen.getByTestId('utm-links-panel');
    expect(panel).toHaveClass('marketing-rounded-frame', 'border');

    for (const link of UTM_LINKS_COPY.links) {
      expect(screen.getByRole('link', { name: link.label })).toHaveAttribute(
        'href',
        link.href
      );
    }
  });

  it('renders the menu final in the server HTML, with no island to wait for', () => {
    render(<UtmLinksLanding />);

    // A client island that grew after load once moved this hero (CLS
    // 0.0686). The server works the menu out; the view only renders the
    // props it gets, with no state or effects, so hydration changes nothing.
    // The panel sits below the copy, so the copy can never move.
    const title = screen.getByRole('heading', { level: 1 });
    expect(
      title.compareDocumentPosition(screen.getByTestId('utm-links-panel')) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    for (const file of [
      'ShareMenuShowcase.tsx',
      'static-menu-classes.ts',
      'ShareMenuShowcaseView.tsx',
      'share-menu-preview.ts',
    ]) {
      const source = readFileSync(resolve(import.meta.dirname, file), 'utf8');
      expect(source).not.toMatch(
        /\buse(?:State|Effect|LayoutEffect|Reducer|SyncExternalStore)\b/
      );
    }
  });
});
