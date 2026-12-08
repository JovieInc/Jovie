// Homepage claim actions. Public signup reopened on 2026-11-09
// (canon/PRODUCT.md) and Tim switched the homepage on 2026-11-12 23:46Z
// ("Switch it"): the hero, header and close enter the one onboarding flow at
// /start, which is what the production certification check
// `stranger-homepage-signup-entry` (scripts/lib/prod-cert-truth.mjs) looks for
// in the homepage HTML. Only the PUBLIC_SIGNUP_CLOSED kill switch brings back
// the invite-only story.
import { render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { signupEntries } from '../../../../../scripts/lib/prod-cert-truth.mjs';
import '@/tests/helpers/homepage-primary-action-dynamic-mock';

vi.mock('@/lib/analytics', () => ({ track: vi.fn(), page: vi.fn() }));
vi.mock('@/lib/queries/useArtistSearchQuery', () => ({
  useArtistSearchQuery: () => ({
    results: [],
    state: 'idle',
    search: vi.fn(),
    clear: vi.fn(),
  }),
}));
vi.mock('@/components/atoms/InvisibleTurnstile', () => ({
  InvisibleTurnstile: () => null,
  isTurnstileClientBypassed: () => true,
  isTurnstileClientConfigured: () => false,
}));
vi.mock('@/lib/content-records/store.server', async () => {
  const { MARKETING_PAGE_KIND } = await import(
    '@/lib/content-records/marketing-page'
  );
  return {
    getLiveContent: async () => ({
      data: MARKETING_PAGE_KIND.defaultRecord('home'),
      source: 'default',
      versionId: null,
      version: null,
      publishedAt: null,
    }),
  };
});
vi.mock('next/navigation', async importOriginal => ({
  ...(await importOriginal<typeof import('next/navigation')>()),
  useRouter: () => ({ push: vi.fn() }),
  usePathname: () => '/',
}));
vi.mock('next/image', () => ({
  default: (props: Record<string, unknown>) => {
    const { fill, priority, quality, ...rest } = props;
    void fill;
    void priority;
    void quality;
    return <img alt='' {...rest} />;
  },
}));

async function renderHomePage() {
  const { default: HomePage } = await import('@/app/(home)/page');
  return render(await HomePage());
}

async function load() {
  const [{ HOMEPAGE_EDITORIAL_COPY, HOMEPAGE_INVITE_ANCHOR }, intents] =
    await Promise.all([
      import('@/data/homepageEditorialCopy'),
      import('@/data/marketingCtaIntents'),
    ]);
  return {
    copy: HOMEPAGE_EDITORIAL_COPY,
    anchor: HOMEPAGE_INVITE_ANCHOR,
    claim: intents.getClaimProfileIntent(),
  };
}

describe('homepage claim actions', { timeout: 60_000 }, () => {
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.resetModules();
  });

  it('has no copy-approval flag left: the homepage start CTA is the default', async () => {
    const { CODE_FLAGS } = await import('@/lib/flags/code-flags');
    expect('HOMEPAGE_START_CTA' in CODE_FLAGS).toBe(false);
  });

  it('keeps Pen cukwe name search in the hero and /start on the claim close', async () => {
    const { copy, anchor, claim } = await load();
    const { HOME_MARKETING_HEADER_CTA } = await import(
      '@/data/marketing/headerCta'
    );
    const { container } = await renderHomePage();

    const primary = screen.getByTestId('homepage-primary-cta');
    expect(claim.href).toBe(
      '/start?starter_prompt=I+want+to+claim+my+profile.'
    );
    expect(primary).toHaveTextContent('Find me');
    expect(screen.getByPlaceholderText('Search your name')).toBeInTheDocument();
    expect(HOME_MARKETING_HEADER_CTA).toEqual({
      label: claim.label,
      href: claim.href,
    });
    // GET form action is the stranger /start entry (not an href on the hero).
    expect(signupEntries(container.innerHTML)).toEqual([]);

    expect(screen.queryByText(copy.hero.note)).not.toBeInTheDocument();
    expect(
      screen.getByRole('heading', { level: 1, name: copy.hero.headline })
    ).toBeInTheDocument();
    expect(
      screen.queryByTestId('homepage-hero-live-profile')
    ).not.toBeInTheDocument();

    // The close is the claim, not the invitation form.
    const close = container.querySelector(`#${anchor}`);
    expect(
      close?.querySelector('[data-testid="waitlist-role-form"]')
    ).toBeNull();
    expect(close).toHaveTextContent(copy.claim.headline.replace('.', ''));
    expect(
      close?.querySelector('[data-testid="homepage-claim-entry"]')
    ).toHaveAttribute('action', claim.href);
    expect(container.innerHTML).not.toContain(copy.invite.headline);
  });

  it('public signup closed: the hero and close keep the invitation form', async () => {
    vi.stubEnv('FEATURE_PUBLIC_SIGNUP_CLOSED', 'true');
    const { anchor } = await load();
    const { container } = await renderHomePage();

    const primary = screen.getByTestId('homepage-primary-cta');
    expect(primary).toHaveTextContent('Find me');
    expect(signupEntries(container.innerHTML)).toEqual([]);
    const close = container.querySelector(`#${anchor}`);
    expect(
      close?.querySelector('[data-testid="waitlist-role-form"]')
    ).not.toBeNull();
  });
});
