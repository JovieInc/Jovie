import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function StudioFrame({
  children,
  className,
}: Readonly<{ children: ReactNode; className?: string }>) {
  return (
    <div
      className={cn(
        'min-h-[360px] overflow-hidden rounded-lg border border-white/10 bg-base text-white dark:text-white shadow-2xl',
        className
      )}
    >
      {children}
    </div>
  );
}
