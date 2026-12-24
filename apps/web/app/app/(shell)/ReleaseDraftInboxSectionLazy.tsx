'use client';

import dynamic from 'next/dynamic';

/**
 * Release drafts are rare, so their card, confirm dialog and decision code
 * load in their own chunk instead of the inbox's first download. It still
 * renders on the server, so the section never shifts the page.
 */
export const ReleaseDraftInboxSectionLazy = dynamic(() =>
  import(
    '@/components/features/opportunity-inbox/ReleaseDraftInboxSection'
  ).then(module => module.ReleaseDraftInboxSection)
);
