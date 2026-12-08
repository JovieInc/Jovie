'use client';

import dynamic from 'next/dynamic';

// Admin has no shell search. Ovie and customer sections share the centered
// top-bar field (search-centered-top).
export const HeaderSearchFieldLazy = dynamic(() =>
  import('@/components/shell/HeaderSearchField').then(
    module => module.HeaderSearchField
  )
);
