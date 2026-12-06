'use client';

import dynamic from 'next/dynamic';

// Operator and admin sections render no top-bar search, so keep the field out
// of their initial shell bundle; customer sections still server-render it.
export const HeaderSearchFieldLazy = dynamic(() =>
  import('@/components/shell/HeaderSearchField').then(
    module => module.HeaderSearchField
  )
);
