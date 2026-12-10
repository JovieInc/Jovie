import type { ReactNode } from 'react';
import { cn } from '@/lib/utils';

export function BlogArticleFrame({
  children,
  className,
}: {
  readonly children: ReactNode;
  readonly className?: string;
}) {
  return (
    <article className={cn('min-h-screen', className)}>{children}</article>
  );
}
