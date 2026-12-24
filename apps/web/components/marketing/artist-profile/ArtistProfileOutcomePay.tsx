'use client';

import dynamic from 'next/dynamic';
import { PAY_PAGE_COPY } from '@/data/marketing/payPageCopy';

// The server sends the finished picture, so its script can load after the page.
const PaySheetPreview = dynamic(() =>
  import('../PaySheetPreview').then(mod => mod.PaySheetPreview)
);

/** The Support outcome: the demo artist's live pay content, for display only. */
export function ArtistProfileOutcomePay() {
  return (
    <PaySheetPreview
      label={PAY_PAGE_COPY.hero.productLabel}
      className='ap-outcomes__pay'
    />
  );
}
