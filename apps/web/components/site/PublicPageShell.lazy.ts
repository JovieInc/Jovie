// @coverage-via apps/web/components/site/PublicPageShell.lazy.test.tsx
'use client';

import dynamic from 'next/dynamic';

/**
 * The public frame for `app/not-found.tsx`. Next puts the root 404 in every
 * route's initial JS, so a direct import made each page download the marketing
 * header, footer and sign-in client (JOV-7815). It still renders on the server.
 */
export const LazyPublicPageShell = dynamic(() =>
  import('./PublicPageShell').then(mod => mod.PublicPageShell)
);
