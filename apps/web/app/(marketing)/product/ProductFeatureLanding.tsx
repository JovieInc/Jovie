import { Button } from '@jovie/ui';
import Link from 'next/link';
import {
  MarketingFeatureHero,
  type MarketingFeatureHeroKind,
  MarketingPageShell,
} from '@/components/marketing';
import { resolveMarketingAuthPrefetch } from '@/data/marketing/authEntryPrefetch';
import { PRODUCT_PAGE_COPY } from '@/data/marketing/productPageCopy';
import { getClaimProfileIntent } from '@/data/marketingCtaIntents';
import { FeatureReleaseHeader } from './FeatureReleaseHeader';

interface ProductFeatureLandingProps {
  /** Route slug; names the heading id and the `${slug}-panel` test id. */
  readonly slug: string;
  /** Repo path of the page component, for the section owner contract. */
  readonly owner: string;
  /** What the page showcases: a phone-sized product or a compact panel. */
  readonly kind: Exclude<MarketingFeatureHeroKind, 'wide'>;
  /** Opens the panel with the shared demo release (release pages only). */
  readonly showRelease?: boolean;
  readonly copy: {
    readonly headline: string;
    readonly support: string;
    readonly links: readonly {
      readonly href: string;
      readonly label: string;
    }[];
  };
  /** The real product component shown beside the copy. */
  readonly children: React.ReactNode;
}

/** The first sentence leads the hero; the rest follows below it. */
export function splitSupport(support: string): {
  readonly lead: string;
  readonly rest: string;
} {
  const text = support.trim();
  const [, lead, rest] = /^(.+?[.!?])\s+(.+)$/su.exec(text) ?? [];
  return lead && rest ? { lead, rest } : { lead: text, rest: '' };
}

/**
 * Shared /product/* feature page: the shared feature hero with the claim
 * button, the first copy link beside it and the live product beside the
 * copy. The rest of the copy and the remaining links follow, left aligned.
 */
export function ProductFeatureLanding({
  slug,
  owner,
  kind,
  showRelease = false,
  copy,
  children,
}: Readonly<ProductFeatureLandingProps>) {
  const [quietLink, ...moreLinks] = copy.links;
  const claim = getClaimProfileIntent();
  const { lead, rest } = splitSupport(copy.support);

  return (
    <MarketingPageShell className='bg-base text-primary-token'>
      <MarketingFeatureHero
        kind={kind}
        headingId={`${slug}-title`}
        owner={owner}
        title={copy.headline}
        support={lead}
        primaryCta={claim}
        quietLink={quietLink}
        mediaTestId={`${slug}-panel`}
        footer={
          <div className='public-container pt-12 pb-20 sm:pb-24'>
            {rest ? (
              <p className='max-w-2xl text-base leading-7 text-pretty text-secondary-token'>
                {rest}
              </p>
            ) : null}
            {moreLinks.length > 0 ? (
              <ul
                aria-label={PRODUCT_PAGE_COPY.feature.relatedLinksLabel}
                className='mt-8 flex flex-wrap gap-x-6 gap-y-2 text-sm'
              >
                {moreLinks.map(link => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      className='focus-ring-themed rounded-full text-tertiary-token underline-offset-4 hover:text-primary-token hover:underline'
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            ) : null}
            <div className='mt-10'>
              <Button asChild variant='secondary' size='md'>
                <Link
                  href={claim.href}
                  prefetch={resolveMarketingAuthPrefetch(claim.href)}
                  data-testid='feature-closing-cta'
                >
                  {claim.label}
                </Link>
              </Button>
            </div>
          </div>
        }
      >
        {showRelease ? (
          <div className='flex flex-col gap-5'>
            <FeatureReleaseHeader />
            {children}
          </div>
        ) : (
          children
        )}
      </MarketingFeatureHero>
    </MarketingPageShell>
  );
}
