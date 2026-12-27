// @coverage-via apps/web/tests/unit/app/public-cta-guard.test.ts
'use client';

import { ArrowUpRight } from 'lucide-react';
import Link from 'next/link';
import type { CSSProperties } from 'react';
import { cn } from '@/lib/utils';
import type { HeaderFlyoutMultiMenu } from './headerNavEntries';
import { useMarketingNativePopover } from './use-marketing-native-popover';

/** Native popover + anchor flyout; class toggle fallback when unsupported. */
export function MarketingGlassFlyout({
  menu,
  open,
  pathname,
}: Readonly<{
  menu: HeaderFlyoutMultiMenu;
  pathname?: string | null;
  open: boolean;
}>) {
  const { panelRef, nativePopover } = useMarketingNativePopover(open);
  const compact = menu.links.every(link => !link.description);

  return (
    <div
      ref={panelRef}
      id={`marketing-header-flyout-${menu.id}`}
      // Closed panels stay mounted but must not steal Tab into main.
      inert={!open ? true : undefined}
      aria-hidden={!open}
      {...(nativePopover ? { popover: 'manual' as const } : {})}
      style={
        {
          positionAnchor: `--marketing-flyout-${menu.id}`,
        } as CSSProperties
      }
      className={cn(
        'marketing-glass-header__flyout',
        compact && 'marketing-glass-header__flyout--compact',
        open && 'marketing-glass-header__flyout--open'
      )}
    >
      <div className='marketing-glass-header__flyout-inner'>
        <p className='marketing-glass-header__flyout-heading'>{menu.heading}</p>
        <div className='marketing-glass-header__flyout-grid'>
          {menu.links.map((link, index) => (
            <Link
              href={link.href}
              aria-current={pathname === link.href ? 'page' : undefined}
              key={`${menu.id}-${link.label}`}
              className='marketing-glass-header__flyout-link focus-ring-themed'
            >
              {compact ? null : (
                <span
                  className='marketing-glass-header__flyout-number'
                  aria-hidden='true'
                >
                  {(index + 1).toString().padStart(2, '0')}
                </span>
              )}
              <span className='min-w-0'>
                <span className='marketing-glass-header__flyout-label'>
                  {link.label}
                </span>
                {link.description ? (
                  <span className='marketing-glass-header__flyout-description'>
                    {link.description}
                  </span>
                ) : null}
              </span>
              {compact ? (
                <ArrowUpRight
                  aria-hidden='true'
                  className='marketing-glass-header__flyout-arrow'
                  size={16}
                  strokeWidth={1.8}
                />
              ) : null}
            </Link>
          ))}
        </div>
      </div>
    </div>
  );
}
