// @coverage-via apps/web/components/features/profile/ProfileFeaturedShelf.test.tsx
'use client';

import Link from 'next/link';
import { type ComponentProps, createContext, useContext } from 'react';

/** Display-only examples must not publish fictitious profile or release URLs. */
export const ProfileIllustration = createContext(false);

export function ProfileExampleLink(props: ComponentProps<typeof Link>) {
  if (useContext(ProfileIllustration)) {
    return <span className={props.className}>{props.children}</span>;
  }
  return <Link {...props} />;
}
