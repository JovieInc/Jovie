import type { ComponentPropsWithoutRef, CSSProperties, ReactNode } from 'react';
import { cn } from '@/lib/utils';
import { MarketingContainer } from './MarketingContainer';
import './MarketingOpticalGrid.css';

const MOBILE_COLUMNS = 4;
const DESKTOP_COLUMNS = 12;
const GRID_COLUMNS = Array.from(
  { length: DESKTOP_COLUMNS },
  (_, index) => index + 1
);

const gridStyle = {
  '--marketing-grid-mobile-columns': MOBILE_COLUMNS,
  '--marketing-grid-desktop-columns': DESKTOP_COLUMNS,
} as CSSProperties;

export function MarketingOpticalGrid({
  children,
  overlay = false,
}: Readonly<{ children: ReactNode; overlay?: boolean | 'audit' }>) {
  return (
    <MarketingContainer width='page'>
      <div
        className='marketing-optical-grid'
        data-marketing-grid
        style={gridStyle}
      >
        {children}
        {overlay && (
          <div
            className='marketing-optical-grid__overlay'
            data-marketing-grid-overlay
            data-audit-only={overlay === 'audit' || undefined}
            aria-hidden='true'
          >
            {GRID_COLUMNS.map(column => (
              <span key={column} data-marketing-grid-column={column} />
            ))}
          </div>
        )}
      </div>
    </MarketingContainer>
  );
}

export function MarketingGridBand({
  as: Band = 'div',
  className,
  children,
  ...props
}: Readonly<ComponentPropsWithoutRef<'section'> & { as?: 'div' | 'section' }>) {
  return (
    <Band
      {...props}
      className={cn('marketing-optical-grid__band', className)}
      data-marketing-grid-band
    >
      {children}
    </Band>
  );
}

export function MarketingGridCell({
  id,
  className,
  children,
  desktop,
}: Readonly<{
  id: string;
  className?: string;
  children: ReactNode;
  desktop?: readonly [start: number, end: number];
}>) {
  const style = desktop
    ? ({
        '--marketing-grid-placement': `${desktop[0]} / ${desktop[1]}`,
      } as CSSProperties)
    : undefined;

  return (
    <div
      className={cn('marketing-optical-grid__cell', className)}
      data-marketing-grid-cell={id}
      style={style}
    >
      {children}
    </div>
  );
}
