import Link from 'next/link';
import { MarketingContainer } from '@/components/marketing/MarketingContainer';
import { PRODUCT_EXPLORE_GROUPS } from '@/data/productExploreLinks';

/**
 * A quiet, plain index of the product pages that are not in the footer. No
 * cards, no icons: text links in two lists, on the matte page background.
 */
export function ProductExploreLinks() {
  return (
    <aside
      aria-labelledby='product-explore-heading'
      data-testid='product-explore-links'
      className='py-12 sm:py-16'
    >
      <MarketingContainer width='page'>
        <h2
          id='product-explore-heading'
          className='marketing-type-section truncate text-balance'
        >
          Explore
        </h2>
        <div className='mt-6 grid gap-10 sm:grid-cols-2'>
          {PRODUCT_EXPLORE_GROUPS.map(group => (
            <nav key={group.id} aria-labelledby={`product-explore-${group.id}`}>
              <h3
                id={`product-explore-${group.id}`}
                className='border-b border-subtle pb-3 text-balance text-sm font-medium text-primary-token'
              >
                {group.title}
              </h3>
              <ul className='mt-2 flex list-none flex-col p-0'>
                {group.links.map(link => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      prefetch={false}
                      className='focus-ring-themed inline-flex min-h-11 items-center text-sm text-secondary-token underline-offset-4 hover:text-primary-token hover:underline'
                    >
                      {link.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </nav>
          ))}
        </div>
      </MarketingContainer>
    </aside>
  );
}
