'use client';

import { createContext, useContext } from 'react';
import type { getPublicWebsiteLinks } from '@/lib/profile/social-link-limits';

export const WebsiteLinksContext = createContext<
  ReturnType<typeof getPublicWebsiteLinks>
>([]);

export function ProfileWebsiteLinks() {
  const links = useContext(WebsiteLinksContext);
  if (!links.length) return null;
  return (
    <nav
      aria-label='Artist Links'
      className='flex min-w-0 flex-wrap gap-x-4 gap-y-1'
    >
      {links.map(link => (
        <a
          key={link.id}
          href={link.href}
          rel='noopener noreferrer nofollow ugc'
          className='inline-flex min-h-11 min-w-0 items-center wrap-anywhere rounded-sm text-sm font-medium text-primary-token underline decoration-secondary-token underline-offset-4 hover:decoration-current focus-visible:outline-2 focus-visible:outline-focus'
        >
          {link.title}
        </a>
      ))}
    </nav>
  );
}
