'use client';

import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { DrawerSurfaceCard } from './DrawerSurfaceCard';

export interface DrawerTabbedCardProps {
  readonly sectionKind?: 'facts' | 'links' | 'status' | 'details';
  readonly tabs: ReactNode;
  readonly children: ReactNode;
  readonly controls?: ReactNode;
  readonly className?: string;
  readonly tabsContainerClassName?: string;
  readonly contentClassName?: string;
  readonly testId?: string;
  readonly surfaceVariant?: 'card' | 'flat';
}

export function DrawerTabbedCard({
  sectionKind,
  tabs,
  children,
  controls,
  className,
  tabsContainerClassName,
  contentClassName,
  testId,
  surfaceVariant = 'flat',
}: DrawerTabbedCardProps) {
  return (
    <DrawerSurfaceCard
      variant={surfaceVariant}
      data-right-rail-section={sectionKind}
      className={cn(
        'flex min-h-0 flex-1 flex-col overflow-hidden',
        surfaceVariant === 'flat'
          ? 'pb-3 pt-1.5 overflow-visible'
          : '-mx-2.5 p-2.5',
        className
      )}
      testId={testId}
    >
      <div
        className={cn(
          'flex shrink-0 items-start gap-2',
          tabsContainerClassName
        )}
      >
        <div className='min-w-0 flex-1 [&>*]:w-full'>{tabs}</div>
        {controls ? (
          <div className='shrink-0 self-center'>{controls}</div>
        ) : null}
      </div>
      <div
        data-scroll-mode='internal'
        data-testid={testId ? `${testId}-scroll-region` : undefined}
        className={cn(
          'min-h-0 flex-1 overflow-y-auto overflow-x-hidden overscroll-contain',
          surfaceVariant === 'flat'
            ? '-mx-3 lg:-mx-4 lg:px-4 pb-2 px-3 pt-2'
            : 'pb-2 pr-2 pt-2',
          contentClassName
        )}
      >
        {children}
      </div>
    </DrawerSurfaceCard>
  );
}
