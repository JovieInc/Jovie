import type { Metadata } from 'next';
import type { ReactNode } from 'react';
import { HELP_CENTER_TITLE } from '@/lib/help-center-home.mjs';

export const metadata: Metadata = {
  title: {
    default: HELP_CENTER_TITLE,
    template: `%s | ${HELP_CENTER_TITLE}`,
  },
};

export default function DocsLayout({ children }: { children: ReactNode }) {
  return children;
}
