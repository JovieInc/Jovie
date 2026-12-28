import { JovieWordmark } from '@jovie/ui/brand';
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
    /**
     * Marketing header only: draws the living wordmark at the header's size,
     * folded into its O while true. Leave unset for the static logo.
     */
    readonly collapsed?: boolean;
    readonly prefetch?: boolean;
    readonly variant?: LogoVariant;
    readonly 'data-testid'?: string;
  }> {}

/** 16px on a phone; MarketingHeader.css draws it at 14px beside the links. */
const HEADER_NAME_HEIGHT_PX = 16;

export function LogoLink({
  href = '/',
  className,
  logoSize = 'sm',
  logoMarkSize,
  collapsed,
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
      {collapsed === undefined ? (
        <Logo
          size={logoSize}
          markSize={logoMarkSize}
          variant={variant}
          data-testid={dataTestId}
        />
      ) : (
        <JovieWordmark height={HEADER_NAME_HEIGHT_PX} collapsed={collapsed} />
      )}
    </Link>
  );
}
