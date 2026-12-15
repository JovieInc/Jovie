'use client';

import { useEffect, useRef } from 'react';
import { measureMarketingDisplayInk } from './marketing-display-ink';
import './MarketingDisplayHeading.css';

export function MarketingDisplayHeading({
  as: Heading,
  children,
}: Readonly<{ as: 'h1' | 'h2'; children: string }>) {
  const inkRef = useRef<HTMLSpanElement>(null);

  useEffect(() => {
    const ink = inkRef.current;
    if (!ink || !document.fonts) return;
    const context = document.createElement('canvas').getContext('2d');
    if (!context) return;
    let active = true;
    const updateInk = () => {
      if (!active) return;
      const offset = measureMarketingDisplayInk(ink, context);
      if (offset === null) {
        ink.style.removeProperty('--marketing-display-ink-offset');
        delete ink.dataset.marketingDisplayMeasured;
        return;
      }
      ink.style.setProperty('--marketing-display-ink-offset', `${offset}px`);
      ink.dataset.marketingDisplayMeasured = 'true';
    };

    void document.fonts.ready.then(updateInk);
    document.fonts.addEventListener('loadingdone', updateInk);
    window.addEventListener('resize', updateInk);

    return () => {
      active = false;
      document.fonts.removeEventListener('loadingdone', updateInk);
      window.removeEventListener('resize', updateInk);
    };
  }, [children]);

  return (
    <Heading className='marketing-display-heading' data-marketing-display>
      <span className='marketing-display-heading__ink' ref={inkRef}>
        {children}
      </span>
    </Heading>
  );
}
