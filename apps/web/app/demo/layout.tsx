import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import '../../styles/system-b-app.css';
import { NOINDEX_ROBOTS } from '@/lib/seo/noindex-metadata';

export const metadata: Metadata = {
  robots: NOINDEX_ROBOTS,
};

export const revalidate = false;

// No Suspense here: it would send HTTP 200 before a page can call notFound().
// Pages that read the URL on the client wrap themselves.
export default function DemoLayout({
  children,
}: Readonly<{
  children: ReactNode;
}>) {
  return children;
}
