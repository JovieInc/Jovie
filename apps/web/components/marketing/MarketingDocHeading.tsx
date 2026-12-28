import type { ReactNode } from 'react';
import { MarketingContainer } from './MarketingContainer';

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

/** Keep the reading measure inside the same page gutter as the hero. */
export function MarketingDocColumn({
  width,
  className,
  children,
}: {
  readonly width: 'page' | 'prose';
  readonly className?: string;
  readonly children: ReactNode;
}) {
  return (
    <MarketingContainer width='page' className={className}>
      {width === 'prose' ? (
        <div className='max-w-prose-canonical'>{children}</div>
      ) : (
        children
      )}
    </MarketingContainer>
  );
}
