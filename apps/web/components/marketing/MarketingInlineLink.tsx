import Link from 'next/link';
import type { ReactNode } from 'react';

export interface MarketingInlineLinkProps {
  readonly href: string;
  readonly children: ReactNode;
}

/** Underlined in-prose link for marketing copy. */
export function MarketingInlineLink({
  href,
  children,
}: MarketingInlineLinkProps) {
  return (
    <Link
      href={href}
      className='text-primary-token underline decoration-subtle underline-offset-4 transition-colors hover:decoration-strong focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-accent'
    >
      {children}
    </Link>
  );
}
