import type { CSSProperties, ReactNode } from 'react';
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
}: Readonly<{ children: ReactNode; overlay?: boolean }>) {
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
            aria-hidden='true'
          >
            {GRID_COLUMNS.map(column => (
              <span
                key={column}
                data-marketing-grid-column={column}
                data-desktop-only={column > MOBILE_COLUMNS || undefined}
              />
            ))}
          </div>
        )}
      </div>
    </MarketingContainer>
  );
}

export function MarketingGridBand({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <div className='marketing-optical-grid__band' data-marketing-grid-band>
      {children}
    </div>
  );
}

export function MarketingGridCell({
  id,
  children,
  desktop,
}: Readonly<{
  id: string;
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
      className='marketing-optical-grid__cell'
      data-marketing-grid-cell={id}
      style={style}
    >
      {children}
    </div>
  );
}
