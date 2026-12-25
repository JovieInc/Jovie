import { render, screen, within } from '@testing-library/react';
import type { ReactNode } from 'react';
import { renderToString } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

vi.mock('next/image', () => ({
  default: ({ alt, src }: { alt: string; src: string }) => (
    <span data-alt={alt} data-src={src} />
  ),
}));

import { LINK_ANALYTICS_COPY } from '@/data/linkAnalyticsCopy';
import {
  buildLinkAnalyticsFixture,
  LINK_ANALYTICS_SSR_NOW,
} from '@/lib/marketing/linkAnalyticsFixture';
import { formatShortDateUTC } from '@/lib/utils/date-formatting';
import { splitSupport } from '../ProductFeatureLanding';
import { LinkAnalyticsLanding } from './LinkAnalyticsLanding';

describe('LinkAnalyticsLanding', () => {
  it('renders the live analytics panel in the hero', () => {
    render(<LinkAnalyticsLanding />);

    const hero = screen.getByTestId('marketing-section-hero');
    expect(hero.tagName).toBe('SECTION');
    expect(hero).toHaveAttribute(
      'data-marketing-variant',
      'split-screenshot-right'
    );
    expect(hero).toHaveAttribute(
      'data-marketing-owner',
      'apps/web/app/(marketing)/product/link-analytics/LinkAnalyticsLanding.tsx'
    );
    expect(hero.closest('[data-accent="ion"]')).not.toBeNull();

    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent(LINK_ANALYTICS_COPY.headline);
    expect(heading).toHaveAttribute('data-wrap', 'editorial-title');
    expect(heading.className).not.toMatch(/line-clamp/);
    // The first sentence leads the hero; the rest follows below it.
    const support = splitSupport(LINK_ANALYTICS_COPY.support);
    expect(within(hero).getByText(support.lead)).toBeVisible();
    if (support.rest) expect(screen.getByText(support.rest)).toBeVisible();

    const analytics = screen.getByTestId('release-smart-link-analytics');
    expect(analytics).toBeVisible();
    const panel = screen.getByTestId('link-analytics-panel');
    expect(panel).toHaveClass('marketing-rounded-frame', 'border');
    expect(panel).toContainElement(analytics);
    expect(screen.getByText('Clicks This Week')).toBeVisible();

    for (const link of LINK_ANALYTICS_COPY.links) {
      expect(screen.getByRole('link', { name: link.label })).toHaveAttribute(
        'href',
        link.href
      );
    }
  });

  it('server-renders the analytics panel without wall-clock text', () => {
    const html = renderToString(<LinkAnalyticsLanding />);

    expect(html).toContain(
      formatShortDateUTC(
        buildLinkAnalyticsFixture(LINK_ANALYTICS_SSR_NOW).lastClickAt ?? ''
      )
    );
    expect(html).not.toMatch(/(?:just now)|(?:\d+\s?(?:m|h|d|w|mo|y)\s?ago)/u);
  });
});
