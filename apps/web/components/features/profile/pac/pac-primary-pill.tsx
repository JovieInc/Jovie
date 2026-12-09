'use client';

import { Button } from '@jovie/ui';
import Link from 'next/link';
import type { MouseEvent, ReactNode } from 'react';
import { cn } from '@/lib/utils';

export type PrimaryPillTone = 'solid' | 'glass';
export type PrimaryPillShape = 'compact' | 'card';

const CARD_PILL_HIT_CLASS_NAME =
  'group flex h-11 w-full touch-manipulation items-center focus-visible:outline-none disabled:cursor-not-allowed';
const CARD_PILL_FACE_CLASS_NAME =
  'flex h-7 w-full items-center justify-center gap-1.5 rounded-full bg-(--profile-mode-card-cta-bg) px-4 text-mid font-medium leading-none text-(--profile-mode-card-cta-fg) transition-opacity duration-subtle group-hover:opacity-90 group-focus-visible:ring-2 group-focus-visible:ring-focus group-disabled:opacity-60';

export function PrimaryPill({
  children,
  onClick,
  href,
  external,
  type = 'button',
  disabled,
  ariaLabel,
  tone = 'solid',
  shape = 'compact',
}: Readonly<{
  children: ReactNode;
  onClick?: (event: MouseEvent<HTMLElement>) => void;
  href?: string;
  external?: boolean;
  type?: 'button' | 'submit';
  disabled?: boolean;
  ariaLabel?: string;
  tone?: PrimaryPillTone;
  shape?: PrimaryPillShape;
}>) {
  const isCard = shape === 'card';
  const className = isCard
    ? CARD_PILL_HIT_CLASS_NAME
    : cn(
        'inline-flex h-11 shrink-0 items-center justify-center gap-1.5 rounded-full px-3 text-2xs font-semibold leading-none transition-opacity duration-subtle hover:opacity-90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-on-media/70 disabled:opacity-60',
        tone === 'glass'
          ? 'profile-glass-pill'
          : 'bg-btn-primary text-btn-primary-foreground shadow-sm'
      );
  const content = isCard ? (
    <span className={CARD_PILL_FACE_CLASS_NAME}>{children}</span>
  ) : (
    children
  );

  if (href && href.startsWith('/')) {
    return (
      <Link
        href={href}
        prefetch={false}
        className={className}
        onClick={onClick}
        aria-label={ariaLabel}
      >
        {content}
      </Link>
    );
  }

  if (href) {
    return (
      <a
        href={href}
        target={external ? '_blank' : undefined}
        rel={external ? 'noopener noreferrer' : undefined}
        className={className}
        onClick={onClick}
        aria-label={ariaLabel}
      >
        {content}
      </a>
    );
  }

  return (
    <Button
      type={type}
      variant={tone === 'glass' ? 'secondary' : 'primary'}
      size='md'
      onClick={onClick}
      disabled={disabled}
      aria-label={ariaLabel}
    >
      {content}
    </Button>
  );
}
