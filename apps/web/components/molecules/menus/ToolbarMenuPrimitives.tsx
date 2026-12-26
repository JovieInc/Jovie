import type { ReactNode } from 'react';

// TableFilterDropdown still imports these names. Its Radix atoms own the surface and rows.
export {
  DROPDOWN_CONTENT_BASE as TOOLBAR_MENU_CONTENT_CLASS,
  MENU_ITEM_BASE as TOOLBAR_MENU_ITEM_CLASS,
  MENU_SEPARATOR_BASE as TOOLBAR_MENU_SEPARATOR_CLASS,
  MENU_SHORTCUT_BASE as TOOLBAR_MENU_HEADER_BADGE_CLASS,
} from '@jovie/ui';

export const TOOLBAR_MENU_HEADER_CLASS =
  'flex items-center gap-2 px-2.5 py-1.5';

export function ToolbarMenuRow({
  leadingVisual,
  label,
  trailingVisual,
}: Readonly<{
  leadingVisual?: ReactNode;
  label: ReactNode;
  trailingVisual?: ReactNode;
}>) {
  return (
    <>
      {leadingVisual && <span data-menu-leading>{leadingVisual}</span>}
      <span className='min-w-0 flex-1 truncate text-left'>{label}</span>
      {trailingVisual && <span data-menu-trailing>{trailingVisual}</span>}
    </>
  );
}
