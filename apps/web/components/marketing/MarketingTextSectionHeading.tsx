import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface MarketingTextSectionHeadingProps {
  readonly eyebrow: string;
  readonly title: string;
  readonly titleId: string;
  readonly body?: string;
  readonly align?: 'start' | 'center';
  readonly titleTone?: 'inherit' | 'primary';
  readonly children?: ReactNode;
}

/**
 * Text-only section heading used by product landings: eyebrow, heading and an
 * optional body, with the section's own content (grid, steps, CTA) below.
 */
export function MarketingTextSectionHeading({
  eyebrow,
  title,
  titleId,
  body,
  align = 'start',
  titleTone = 'inherit',
  children,
}: Readonly<MarketingTextSectionHeadingProps>) {
  return (
    <div
      className={cn('mx-auto max-w-3xl', align === 'center' && 'text-center')}
    >
      <p className='homepage-section-eyebrow'>{eyebrow}</p>
      <h2
        id={titleId}
        className={cn(
          'mt-3 text-balance text-2xl font-semibold tracking-tight',
          titleTone === 'primary' && 'text-primary-token',
          'sm:text-3xl line-clamp-2'
        )}
      >
        {title}
      </h2>
      {body ? (
        <p className='mt-3 text-pretty leading-7 text-secondary-token'>
          {body}
        </p>
      ) : null}
      {children}
    </div>
  );
}
