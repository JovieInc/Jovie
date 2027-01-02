import { render, screen } from '@testing-library/react';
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
import { generateQrCodeDataUrl } from '@/lib/utils/qr-code';
import { LinkAnalyticsLanding } from './LinkAnalyticsLanding';
import LinkAnalyticsPage from './page';

const QR_SRC = 'data:image/png;base64,dGVzdA==';

describe('LinkAnalyticsLanding', () => {
  it('renders the live analytics panel in the hero', () => {
    render(<LinkAnalyticsLanding qrSrc={QR_SRC} />);

    const hero = screen.getByTestId('marketing-section-hero');
    expect(hero.tagName).toBe('SECTION');
    expect(hero).toHaveAttribute('data-marketing-variant', 'centered-stage');
    expect(hero).toHaveAttribute(
      'data-marketing-owner',
      'apps/web/app/(marketing)/product/link-analytics/LinkAnalyticsLanding.tsx'
    );

    const heading = screen.getByRole('heading', { level: 1 });
    expect(heading).toHaveTextContent(LINK_ANALYTICS_COPY.headline);
    expect(heading).toHaveAttribute('data-wrap', 'editorial-title');
    expect(heading.className).not.toMatch(/line-clamp/);
    expect(screen.getByText(LINK_ANALYTICS_COPY.support)).toBeVisible();

    const analytics = screen.getByTestId('release-smart-link-analytics');
    expect(analytics).toBeVisible();
    const panel = screen.getByTestId('link-analytics-panel');
    expect(panel).toHaveClass('marketing-rounded-frame', 'border');
    expect(panel).toContainElement(analytics);
    expect(screen.getByText('Clicks This Week')).toBeVisible();

    expect(
      screen.getAllByRole('link', { name: 'Claim your profile' })
    ).toHaveLength(2);
  });

  it('shows share, scan and audience without promising unsupported attribution', () => {
    render(<LinkAnalyticsLanding qrSrc={QR_SRC} />);

    const headings = screen.getAllByRole('heading', { level: 2 });
    const { share, qr, audience, close } = LINK_ANALYTICS_COPY;
    expect(headings.map(heading => heading.textContent)).toEqual([
      share.title,
      qr.title,
      audience.title,
      close.title,
    ]);
    expect(screen.getByTestId('share-menu-showcase')).toHaveTextContent(
      'Copy Link'
    );
    expect(screen.getByTestId('audience-overview')).toBeVisible();
    expect(
      screen.queryByText(/which post|from a click to a person|see the scans/i)
    ).toBeNull();
  });

  it('server-renders the analytics panel and QR without wall-clock text', async () => {
    const html = renderToString(await LinkAnalyticsPage());
    const url = 'https://jov.ie/product/link-analytics';
    expect(html).toContain(`data-alt="${url}"`);
    expect(html).toContain(await generateQrCodeDataUrl(url, 240));

    expect(html).toContain(
      formatShortDateUTC(
        buildLinkAnalyticsFixture(LINK_ANALYTICS_SSR_NOW).lastClickAt ?? ''
      )
    );
    expect(html).not.toMatch(/(?:just now)|(?:\d+\s?(?:m|h|d|w|mo|y)\s?ago)/u);
  });
});
