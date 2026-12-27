import Link from 'next/link';
import { Logo, type LogoVariant } from '@/components/atoms/Logo';
import type { BrandMarkSize } from '@/lib/brand/tokens';
import { cn } from '@/lib/utils';

interface LogoLinkProps
  extends Readonly<{
    readonly href?: string;
    readonly className?: string;
    readonly logoSize?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
    readonly logoMarkSize?: BrandMarkSize;
    readonly prefetch?: boolean;
    readonly variant?: LogoVariant;
    readonly 'data-testid'?: string;
  }> {}

export function LogoLink({
  href = '/',
  className,
  logoSize = 'sm',
  logoMarkSize,
  prefetch,
  variant = 'word',
  'data-testid': dataTestId = 'site-logo',
}: LogoLinkProps) {
  return (
    <Link
      href={href}
      prefetch={prefetch}
      className={cn('press flex items-center space-x-2', className)}
      data-press-scale='none'
      aria-label='Jovie'
      data-testid={`${dataTestId}-link`}
    >
      <Logo
        size={logoSize}
        markSize={logoMarkSize}
        variant={variant}
        data-testid={dataTestId}
      />
    </Link>
  );
}
