import Link from 'next/link';

export interface MarketingLinkListItem {
  readonly href: string;
  readonly label: string;
  readonly description: string;
}

export interface MarketingLinkListProps {
  readonly items: readonly MarketingLinkListItem[];
}

/** Two-column list of titled links with a one-line description each. */
export function MarketingLinkList({ items }: MarketingLinkListProps) {
  return (
    <ul className='mt-6 grid gap-6 sm:grid-cols-2'>
      {items.map(item => (
        <li key={item.href}>
          <Link
            href={item.href}
            className='text-base font-medium text-primary-token underline decoration-subtle underline-offset-4 transition-colors hover:decoration-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
          >
            {item.label}
          </Link>
          <p className='mt-2 text-sm leading-relaxed text-secondary-token'>
            {item.description}
          </p>
        </li>
      ))}
    </ul>
  );
}
