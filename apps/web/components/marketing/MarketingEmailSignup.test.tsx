import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { isEditorialFooterCtaPath } from '@/lib/marketing/editorial-content-routes';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { MarketingEmailSignup } from './MarketingEmailSignup';

const route = vi.hoisted(() => ({ pathname: '/blog' as string | null }));
vi.mock('next/navigation', () => ({ usePathname: () => route.pathname }));
vi.mock('@/app/(marketing)/changelog/ChangelogEmailSignup', () => ({
  ChangelogEmailSignup: ({
    source,
    marketingSection,
    marketingStrip,
    deferSecurityCheck,
    align,
    copy,
  }: {
    source: string;
    copy?: { subscribedDescription?: string };
    marketingSection?: boolean;
    marketingStrip?: boolean;
    deferSecurityCheck?: boolean;
    align?: string;
  }) => (
    <div
      data-testid='signup'
      data-marketing-section={marketingSection}
      data-marketing-strip={marketingStrip}
      data-defer-security-check={deferSecurityCheck}
      data-align={align}
      data-subscribed-description={copy?.subscribedDescription}
    >
      {source}
    </div>
  ),
}));

describe('MarketingEmailSignup placement', () => {
  it.each([
    '/blog',
    '/engineering',
    '/launch',
    '/cli',
    '/developers',
    '/download',
  ])(
    'does not collect addresses without a working broadcast sender on %s',
    pathname => {
      route.pathname = pathname;
      const { container } = render(<MarketingEmailSignup />);
      expect(container).toBeEmptyDOMElement();
    }
  );
  it('tells an already-subscribed visitor they receive product updates', () => {
    route.pathname = '/pricing';
    render(<MarketingEmailSignup broadcastAvailable />);
    expect(screen.getByTestId('signup')).toHaveAttribute(
      'data-subscribed-description',
      'This email already receives Jovie product updates.'
    );
  });
  it('renders a compact footer strip without the oversized card wrapper', () => {
    route.pathname = '/pricing';
    const { container } = render(<MarketingEmailSignup broadcastAvailable />);
    const wrapper = container.firstElementChild;
    expect(wrapper).toHaveClass('public-container');
    expect(wrapper).not.toHaveClass('max-w-2xl');
    const signup = screen.getByTestId('signup');
    expect(signup).toHaveAttribute('data-marketing-strip', 'true');
    expect(signup).toHaveAttribute('data-align', 'start');
  });
  it.each([
    '/blog',
    '/blog/an-article',
    '/blog/category/music',
    '/blog/authors/tim',
    '/engineering',
    '/engineering/an-article',
    '/changelog/a-release',
    '/about',
    '/support',
    '/pricing',
    '/pay',
    '/artist-profiles',
    '/developers',
  ])('offers product updates on %s with route attribution', async pathname => {
    route.pathname = pathname;
    const { container } = render(<MarketingEmailSignup broadcastAvailable />);
    expect(screen.getByTestId('signup')).toHaveTextContent(
      `marketing:${pathname}`
    );
    expect(screen.getByTestId('signup')).toHaveAttribute(
      'data-marketing-section',
      'true'
    );
    // Footer signups never load the Cloudflare iframe on page view.
    expect(screen.getByTestId('signup')).toHaveAttribute(
      'data-defer-security-check',
      'true'
    );
    await expectNoA11yViolations(container);
  });
  it.each([
    null,
    '/changelog',
    '/engineering/preview',
    '/engineering/preview/article',
    '/renders',
    '/investors',
  ])('avoids duplicate or internal signup on %s', pathname => {
    route.pathname = pathname;
    const { container } = render(<MarketingEmailSignup broadcastAvailable />);
    expect(container).toBeEmptyDOMElement();
  });

  // MarketingFooter reads the same predicate to suppress its generic
  // footer CTA on these routes (marketing routes spec, 2026-09-26) — keep
  // both consumers locked to the one shared source of truth.
  it.each([
    '/blog',
    '/blog/an-article',
    '/blog/category/music',
    '/engineering',
    '/engineering/an-article',
    '/changelog/a-release',
  ])(
    'is the shared editorial predicate MarketingFooter also reads for %s',
    pathname => {
      expect(isEditorialFooterCtaPath(pathname)).toBe(true);
    }
  );

  it.each([
    '/changelog',
    '/engineering/preview',
    '/engineering/preview/article',
  ])('excludes %s from the shared editorial predicate', pathname => {
    expect(isEditorialFooterCtaPath(pathname)).toBe(false);
  });
});
