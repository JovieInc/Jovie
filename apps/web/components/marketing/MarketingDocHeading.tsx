import type { ReactNode } from 'react';

export interface MarketingDocHeadingProps {
  /** Id the enclosing section points its aria-labelledby at. */
  readonly id: string;
  readonly children: ReactNode;
}

/** Section heading for marketing documentation routes. */
export function MarketingDocHeading({
  id,
  children,
}: MarketingDocHeadingProps) {
  return (
    <h2
      id={id}
      className='text-2xl font-semibold tracking-tight text-primary-token line-clamp-2'
    >
      {children}
    </h2>
  );
}
