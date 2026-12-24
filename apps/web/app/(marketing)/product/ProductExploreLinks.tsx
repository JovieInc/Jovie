import Link from 'next/link';
import { MarketingContainer } from '@/components/marketing/MarketingContainer';
import { PRODUCT_PAGE_COPY } from '@/data/marketing/productPageCopy';
import { PRODUCT_EXPLORE_GROUPS } from '@/data/productExploreLinks';

/**
 * A quiet, plain index of the product pages that are not in the footer. No
 * cards, no icons, no columns: centred rows of text links on the page background.
 */
export function ProductExploreLinks() {
  return (
    <aside
      aria-labelledby='product-explore-heading'
      data-testid='product-explore-links'
      className='bg-base py-16 text-center text-primary-token sm:py-20'
    >
      <MarketingContainer width='page'>
        <h2
          id='product-explore-heading'
          className='truncate text-balance text-sm font-medium text-secondary-token'
        >
          {PRODUCT_PAGE_COPY.explore.heading}
        </h2>
        <div className='mt-8 grid justify-items-center gap-8'>
          {PRODUCT_EXPLORE_GROUPS.map(group => (
            <nav key={group.id} aria-label={group.title}>
              <p className='text-xs text-tertiary-token'>{group.title}</p>
              <ul className='mt-3 flex max-w-2xl list-none flex-wrap justify-center gap-x-6 gap-y-2 p-0'>
                {group.links.map(link => (
                  <li key={link.href}>
                    <Link
                      href={link.href}
                      prefetch={false}
                      className='focus-ring-themed inline-flex text-sm text-secondary-token underline-offset-4 hover:text-primary-token hover:underline'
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
