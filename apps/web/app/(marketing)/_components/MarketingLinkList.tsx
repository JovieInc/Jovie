import Link from 'next/link';

export interface MarketingLinkListItem {
  readonly href: string;
  readonly label: string;
  readonly description: string;
}

/** Two-column list of underlined links with a one-line description each. */
export function MarketingLinkList({
  links,
}: Readonly<{ links: readonly MarketingLinkListItem[] }>) {
  return (
    <ul className='mt-6 grid gap-6 sm:grid-cols-2'>
      {links.map(link => (
        <li key={link.href}>
          <Link
            href={link.href}
            prefetch={false}
            className='text-base font-medium text-primary-token underline decoration-subtle underline-offset-4 transition-colors hover:decoration-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
          >
            {link.label}
          </Link>
          <p className='mt-2 text-sm leading-relaxed text-secondary-token'>
            {link.description}
          </p>
        </li>
      ))}
    </ul>
  );
}
