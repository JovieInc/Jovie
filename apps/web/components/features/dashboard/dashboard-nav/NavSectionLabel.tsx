import type { ReactNode } from 'react';

/** Small caption above a sidebar section (e.g. Follow-up). Renders nothing without a label. */
export function NavSectionLabel({
  sectionKey,
  children,
}: Readonly<{ sectionKey: string; children?: ReactNode }>) {
  if (!children) return null;
  return (
    <p
      className='px-(--app-shell-sidebar-inset) pb-1 pt-4 text-3xs font-caption uppercase tracking-wider text-tertiary-token'
      data-nav-section-label={sectionKey}
    >
      {children}
    </p>
  );
}
