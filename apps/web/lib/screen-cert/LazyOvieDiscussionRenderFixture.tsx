'use client';

import dynamic from 'next/dynamic';

export const LazyOvieDiscussionRenderFixture = dynamic(
  () =>
    import('./OvieDiscussionRenderFixture').then(
      module => module.OvieDiscussionRenderFixture
    ),
  { ssr: false }
);
