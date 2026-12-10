'use client';

import { PlainButton } from '@jovie/ui';
import Link from 'next/link';
import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export interface DrawerActionRowProps {
  readonly icon?: ReactNode;
  readonly label: ReactNode;
  readonly trailing?: ReactNode;
  readonly href?: string;
  readonly onClick?: () => void;
  readonly className?: string;
}

export function DrawerActionRow({
  icon,
  label,
  trailing,
  href,
  onClick,
  className,
}: DrawerActionRowProps) {
  const actionClassName = cn(
    'flex items-center gap-2 rounded-full py-1.5 text-left text-xs text-secondary-token transition-[background-color,border-color,color,box-shadow] duration-subtle',
    href
      ? 'min-h-11 w-fit border-0 px-0 lg:min-h-9'
      : 'min-h-9 w-full border border-transparent px-2.5',
    'hover:border-(--app-shell-frame-seam) hover:bg-surface-1 hover:text-primary-token',
    'focus-visible:outline-none focus-visible:border-(--linear-border-focus) focus-visible:bg-surface-1 focus-visible:ring-1 focus-visible:ring-ring',
    className
  );
  const content = (
    <>
      {icon ? <span className='shrink-0'>{icon}</span> : null}
      <span>{label}</span>
      {trailing ? <span className='ml-auto min-w-0'>{trailing}</span> : null}
    </>
  );

  if (href) {
    return (
      <Link href={href} onClick={onClick} className={actionClassName}>
        {content}
      </Link>
    );
  }

  return (
    <PlainButton type='button' onClick={onClick} className={actionClassName}>
      {content}
    </PlainButton>
  );
}
