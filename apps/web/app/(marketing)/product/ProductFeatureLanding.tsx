import Link from 'next/link';
import {
  MarketingCenteredStageHero,
  MarketingPageShell,
} from '@/components/marketing';
import { PRODUCT_PAGE_COPY } from '@/data/marketing/productPageCopy';
import { getClaimProfileIntent } from '@/data/marketingCtaIntents';

interface ProductFeatureLandingProps {
  /** Route slug; names the heading id and the `${slug}-panel` test id. */
  readonly slug: string;
  /** Repo path of the page component, for the section owner contract. */
  readonly owner: string;
  readonly copy: {
    readonly headline: string;
    readonly support: string;
    readonly links: readonly {
      readonly href: string;
      readonly label: string;
    }[];
  };
  /** The real product component shown on the stage. */
  readonly children: React.ReactNode;
}

/**
 * Shared /product/* feature page: the centred-stage hero with the claim
 * button, the first copy link beside it, the live product component on the
 * stage, and the remaining links quietly below.
 */
export function ProductFeatureLanding({
  slug,
  owner,
  copy,
  children,
}: Readonly<ProductFeatureLandingProps>) {
  const [quietLink, ...moreLinks] = copy.links;

  return (
    <MarketingPageShell className='bg-base text-primary-token'>
      <MarketingCenteredStageHero
        headingId={`${slug}-title`}
        owner={owner}
        title={copy.headline}
        support={copy.support}
        primaryCta={getClaimProfileIntent()}
        quietLink={quietLink}
        stageTestId={`${slug}-panel`}
        footer={
          moreLinks.length > 0 ? (
            <ul
              aria-label={PRODUCT_PAGE_COPY.feature.relatedLinksLabel}
              className='mt-12 flex flex-wrap justify-center gap-x-6 gap-y-2 text-sm'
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
          ) : null
        }
      >
        {children}
      </MarketingCenteredStageHero>
    </MarketingPageShell>
  );
}
