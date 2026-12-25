import type { ReactNode } from 'react';

/** The founder checkout pages sit in the narrow billing column. */
export default function YoutubeThumbnailsBillingLayout({
  children,
}: Readonly<{ children: ReactNode }>) {
  return (
    <div className='mx-auto max-w-4xl px-4 py-8 sm:px-6 lg:px-8'>
      {children}
    </div>
  );
}
