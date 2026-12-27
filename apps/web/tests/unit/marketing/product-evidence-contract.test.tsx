/**
 * Product-evidence contract (JOV-6917, invariant `product-page-shows-product`).
 *
 * Every product route in the marketing route manifest must declare the
 * canonical product-evidence component it renders (framed screenshot,
 * interactive primitive mockup, or annotated callout) and the rendered page
 * must expose that evidence inside the hero — i.e. the first top-level
 * section — or the first two top-level sections on mobile ordering.
 *
 * The deliberate-red fixture proves both gates fire: a product route that
 * declares no evidence fails the declaration gate, and a copy-only product
 * page fails the rendered-evidence gate.
 */

import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { render, within } from '@testing-library/react';
import type { ReactElement } from 'react';
import { describe, expect, it, vi } from 'vitest';
import { ARTIST_NOTIFICATIONS_COPY } from '@/data/artistNotificationsCopy';
import {
  isProductRouteEntry,
  MARKETING_ROUTE_MANIFEST,
  type ProductEvidenceDeclaration,
  productEvidenceDeclarationIssue,
  type RouteManifestEntry,
} from '@/data/marketing';
import { getSmartLinkCreateIntent } from '@/data/marketingCtaIntents';

const mutateMock = vi.hoisted(() => vi.fn());
const routerMock = vi.hoisted(() => ({
  push: vi.fn(),
  replace: vi.fn(),
  prefetch: vi.fn(),
  back: vi.fn(),
  forward: vi.fn(),
  refresh: vi.fn(),
}));

vi.mock('next/image', () => ({
  default: (props: { readonly alt?: string; readonly src?: unknown }) => (
    <img
      alt={props.alt ?? ''}
      src={typeof props.src === 'string' ? props.src : ''}
    />
  ),
}));

vi.mock('next/link', () => ({
  default: ({
    href,
    children,
    prefetch: _prefetch,
    ...props
  }: {
    readonly href: string;
    readonly children?: React.ReactNode;
    readonly prefetch?: boolean;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
  useLinkStatus: () => ({ pending: false }),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => routerMock,
  usePathname: () => '/',
  useSearchParams: () => new URLSearchParams(),
  useParams: () => ({}),
}));

vi.mock('@/lib/queries/useConfirmChatMerchActionMutation', () => ({
  useConfirmChatMerchActionMutation: () => ({
    mutate: mutateMock,
    mutateAsync: mutateMock,
    isPending: false,
  }),
}));

vi.mock('@/lib/analytics', async importOriginal => ({
  ...(await importOriginal<Record<string, unknown>>()),
  track: vi.fn(),
}));

import { JovieCardLanding } from '@/app/(marketing)/card/JovieCardLanding';
import DownloadPage from '@/app/(marketing)/download/page';
import { InstantMerchLanding } from '@/app/(marketing)/instant-merch/InstantMerchLanding';
import { CommandPaletteLanding } from '@/app/(marketing)/product/command-palette/CommandPaletteLanding';
import { DspLinksLanding } from '@/app/(marketing)/product/dsp-links/DspLinksLanding';
import { IsrcLanding } from '@/app/(marketing)/product/isrc/IsrcLanding';
import { LinkAnalyticsLanding } from '@/app/(marketing)/product/link-analytics/LinkAnalyticsLanding';
import { ProductLanding } from '@/app/(marketing)/product/ProductLanding';
import { PreSaveLanding } from '@/app/(marketing)/product/pre-save/PreSaveLanding';
import { ReleaseSchedulingLanding } from '@/app/(marketing)/product/release-scheduling/ReleaseSchedulingLanding';
import { UtmLinksLanding } from '@/app/(marketing)/product/utm-links/UtmLinksLanding';
import { SmartLinksLanding } from '@/app/(marketing)/smart-links/SmartLinksLanding';
import { SolutionsRecordBody } from '@/app/(marketing)/solutions/[audience]/sections';
import { PayLanding } from '@/components/features/pay/PayLanding';
import { ArtistNotificationsLanding } from '@/components/marketing/artist-notifications/ArtistNotificationsLanding';
import { ArtistProfileLandingRoute } from '@/components/marketing/artist-profile/ArtistProfileLandingRoute';
import { solutionsArtistsPage } from '@/content/pages/solutions/artists';

// Vitest runs this package with cwd = apps/web.
const WEB_ROOT = process.cwd();
const REPO_ROOT = resolve(WEB_ROOT, '../..');

function componentPathExists(componentPath: string): boolean {
  return (
    existsSync(resolve(REPO_ROOT, componentPath)) ||
    existsSync(resolve(WEB_ROOT, componentPath))
  );
}

/**
 * Rendered-page gate: the declared evidence testId must exist and live
 * inside the hero (first top-level section) or the first two top-level
 * sections — the jsdom proxy for "above the fold on desktop / first two
 * sections on mobile".
 */
function renderedEvidenceIssue(
  container: HTMLElement,
  testId: string,
  declaration?: ProductEvidenceDeclaration
): string | null {
  const root = container.querySelector('main') ?? container;
  const evidence = root.querySelector(`[data-testid="${testId}"]`);
  if (!evidence) {
    return `rendered page does not contain [data-testid="${testId}"]`;
  }
  const topLevelSections = Array.from(
    root.querySelectorAll('section, article')
  ).filter(element => {
    const ancestor = element.parentElement?.closest('section, article');
    return !(ancestor && root.contains(ancestor));
  });
  const fold = topLevelSections.slice(0, 2);
  const withinFold = fold.some(
    section => section === evidence || section.contains(evidence)
  );
  if (!withinFold) {
    return `[data-testid="${testId}"] renders below the first two top-level sections`;
  }
  if (declaration?.kind === 'planned-description') {
    if (
      evidence.getAttribute('data-product-evidence-kind') !==
        declaration.kind ||
      evidence.getAttribute('data-product-evidence-capability') !==
        declaration.capabilityId
    ) {
      return 'planned description does not expose its capability and announcement state';
    }
    if (
      evidence
        .closest('section')
        ?.querySelector('img, canvas, [data-screenshot-scenario]')
    ) {
      return 'planned text fallback must not present a product image';
    }
  }
  return null;
}

const RENDERERS: Readonly<Record<string, () => ReactElement>> = {
  '(marketing)/artist-profiles/page.tsx': () => (
    <ArtistProfileLandingRoute logoPlacement={{ page: '/artist-profiles' }} />
  ),
  '(marketing)/solutions/[audience]/page.tsx': () => (
    <SolutionsRecordBody record={solutionsArtistsPage} />
  ),
  '(marketing)/artist-notifications/page.tsx': () => (
    <ArtistNotificationsLanding copy={ARTIST_NOTIFICATIONS_COPY} />
  ),
  '(marketing)/download/page.tsx': () => <DownloadPage />,
  '(marketing)/pay/page.tsx': () => <PayLanding />,
  '(marketing)/product/link-analytics/page.tsx': () => <LinkAnalyticsLanding />,
  '(marketing)/product/page.tsx': () => <ProductLanding />,
  '(marketing)/product/command-palette/page.tsx': () => (
    <CommandPaletteLanding />
  ),
  '(marketing)/product/release-scheduling/page.tsx': () => (
    <ReleaseSchedulingLanding />
  ),
  '(marketing)/product/dsp-links/page.tsx': () => <DspLinksLanding />,
  '(marketing)/product/utm-links/page.tsx': () => <UtmLinksLanding />,
  '(marketing)/product/isrc/page.tsx': () => <IsrcLanding />,
  '(marketing)/product/pre-save/page.tsx': () => <PreSaveLanding />,
  '(marketing)/card/page.tsx': () => <JovieCardLanding />,
  '(marketing)/smart-links/page.tsx': () => <SmartLinksLanding />,
};

const productRoutes = MARKETING_ROUTE_MANIFEST.filter(isProductRouteEntry);

/** Deliberate-red fixture: a product landing page with copy only. */
function CopyOnlyProductLanding() {
  return (
    <main>
      <section>
        <h1>A product page that only talks about the product</h1>
        <p>This hero describes features but never shows them.</p>
      </section>
      <section>
        <h2>More copy about the product</h2>
        <p>Still no framed screenshot, interactive mockup, or callout.</p>
      </section>
    </main>
  );
}

const COPY_ONLY_FIXTURE_ENTRY: Pick<
  RouteManifestEntry,
  'glob' | 'url' | 'recipeId' | 'status' | 'exempt' | 'productEvidence'
> = {
  glob: '(marketing)/copy-only-fixture/page.tsx',
  url: '/copy-only-fixture',
  recipeId: 'feature',
  status: 'active',
};

describe('product-evidence contract (JOV-6917)', () => {
  it('binds the download hero to its complete accessible heading', () => {
    const { getByRole, getByTestId } = render(<DownloadPage />);
    const heading = getByRole('heading', {
      level: 1,
      name: 'Jovie, Installed Where You Work.',
    });
    expect(getByTestId('marketing-section-hero')).toHaveAttribute(
      'aria-labelledby',
      heading.id
    );
  });

  it('Card uses an honest planned description instead of a destination-profile screenshot', () => {
    const { container } = render(<JovieCardLanding />);
    const hero = container.querySelector<HTMLElement>(
      '[data-testid="marketing-section-hero"]'
    )!;
    expect(within(hero).queryByRole('img')).not.toBeInTheDocument();
    expect(
      within(hero).getByTestId('jovie-card-planned-description')
    ).toHaveTextContent('Coming soon');
    expect(
      within(hero).getByRole('link', { name: 'Join the list' })
    ).toHaveAttribute('href', '#join-the-list');
    expect(container.querySelector('#join-the-list')).toBeInTheDocument();
    expect(
      within(container).queryByRole('heading', { name: 'Founder' })
    ).not.toBeInTheDocument();
    expect(
      within(container).queryByRole('heading', { name: 'Creator' })
    ).not.toBeInTheDocument();
  });

  it('does not let a live product replace UI evidence with a planned description', () => {
    expect(
      productEvidenceDeclarationIssue({
        glob: '(marketing)/product/page.tsx',
        url: '/product',
        productEvidence: {
          kind: 'planned-description',
          capabilityId: 'public-profile',
          componentPath: 'apps/web/app/(marketing)/product/ProductLanding.tsx',
          testId: 'product-description',
        },
      })
    ).toMatch(/requires a public interest-capture capability/);
  });

  it('rejects a planned description borrowed from another route capability', () => {
    const card = MARKETING_ROUTE_MANIFEST.find(entry => entry.url === '/card')!;
    expect(productEvidenceDeclarationIssue({ ...card, url: '/voice' })).toMatch(
      /must match its route capability/
    );
  });

  it('rejects product imagery even when it is stamped as planned text', () => {
    const card = MARKETING_ROUTE_MANIFEST.find(entry => entry.url === '/card')!;
    const { container } = render(
      <main>
        <section>
          <p
            data-testid='jovie-card-planned-description'
            data-product-evidence-kind='planned-description'
            data-product-evidence-capability='jovie-card'
          >
            Coming soon
          </p>
          <img
            src='/public-profile.png'
            alt='A profile presented as Wallet UI'
          />
        </section>
      </main>
    );
    expect(
      renderedEvidenceIssue(
        container,
        card.productEvidence!.testId,
        card.productEvidence
      )
    ).toMatch(/must not present a product image/);
  });

  it('marks every product route with a declared evidence component', () => {
    expect(productRoutes.length).toBeGreaterThan(0);
    const issues = productRoutes.flatMap(entry => {
      const issue = productEvidenceDeclarationIssue(entry);
      if (issue) return [issue];
      if (!componentPathExists(entry.productEvidence!.componentPath)) {
        return [
          `${entry.glob} productEvidence.componentPath does not exist: ${entry.productEvidence!.componentPath}`,
        ];
      }
      return [];
    });
    expect(issues).toEqual([]);
  });

  it('has a renderer for every product route and no extras', () => {
    expect(Object.keys(RENDERERS).sort()).toEqual(
      productRoutes.map(entry => entry.glob).sort()
    );
  });

  it.each(productRoutes.map(entry => [entry.glob, entry] as const))(
    'renders declared evidence above the fold for %s',
    (_glob, entry) => {
      const renderPage = RENDERERS[entry.glob];
      expect(renderPage, `${entry.glob} needs a renderer`).toBeDefined();
      const { container } = render(renderPage!());
      const issue = renderedEvidenceIssue(
        container,
        entry.productEvidence!.testId,
        entry.productEvidence
      );
      expect(issue, issue ?? '').toBeNull();
    }
  );

  it('keeps instant merch on the shell composition root', () => {
    const { container } = render(<InstantMerchLanding />);
    expect(container.querySelectorAll('main')).toHaveLength(0);
  });

  it('binds Smart Links to its outer section jobs without counting hero media as another section', () => {
    const entry = MARKETING_ROUTE_MANIFEST.find(
      route => route.url === '/smart-links'
    )!;
    const { container } = render(<SmartLinksLanding />);
    const root = container.querySelector('main') ?? container;
    const sections = [...root.querySelectorAll('section')].filter(
      section => !section.parentElement?.closest('section')
    );
    const [hero, releaseDay, remembers, everyRelease, close] = sections;
    expect(sections).toHaveLength(5);
    expect(
      within(hero!).getByRole('heading', { level: 1 })
    ).toBeInTheDocument();
    expect(
      within(hero!).getByTestId(entry.productEvidence!.testId)
    ).toBeInTheDocument();
    expect(releaseDay).toHaveAttribute('data-marketing-variant', 'over-time');
    expect(releaseDay!.querySelectorAll('figure')).toHaveLength(2);
    expect(remembers).toHaveAttribute('data-marketing-variant', 'wide-under');
    expect(
      within(remembers!).getByTestId('smart-links-remembers')
    ).toBeInTheDocument();
    expect(everyRelease).toHaveAttribute(
      'data-marketing-variant',
      'wide-under'
    );
    expect(
      within(everyRelease!).getByTestId('smart-links-every-release')
    ).toBeInTheDocument();
    expect(close).toHaveAttribute('data-marketing-variant', 'closing-cover');
    expect(within(close!).getByRole('link')).toHaveAttribute(
      'href',
      getSmartLinkCreateIntent().href
    );
    expect(
      entry.renderedSections.map(binding =>
        binding.kind === 'approved-section'
          ? binding.sectionId
          : binding.proposalId
      )
    ).toEqual([
      'feature-layout',
      'feature-layout',
      'feature-layout',
      'feature-layout',
      'feature-layout',
    ]);
    // Mounted section stamps are declared. Native save proof remains separate.
    expect(entry.bindingEvidence.status).toBe('verified');
  });

  it('fails the declaration gate for a product route with no evidence (deliberate red)', () => {
    expect(isProductRouteEntry(COPY_ONLY_FIXTURE_ENTRY)).toBe(true);
    expect(productEvidenceDeclarationIssue(COPY_ONLY_FIXTURE_ENTRY)).toMatch(
      /no productEvidence declaration/
    );
  });

  it('fails the rendered gate for a copy-only product page (deliberate red)', () => {
    const { container } = render(<CopyOnlyProductLanding />);
    expect(renderedEvidenceIssue(container, 'chat-merch-option-card')).toMatch(
      /does not contain/
    );
  });
});
