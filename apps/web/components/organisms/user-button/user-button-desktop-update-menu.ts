import type { CommonDropdownItem } from '@jovie/ui';
import { INSET_PANEL_SEPARATOR } from '@jovie/ui';
import { ArrowDownToLine, CircleAlert, RotateCcw } from 'lucide-react';
import { DESKTOP_UPDATE_COPY } from '@/data/supportDesktopUpdateCopy';
import type { DesktopUpdateViewState } from '@/lib/desktop/desktop-updates';
import { ACCOUNT_MENU_ROW_CLASS } from './account-menu-row';

const UPDATE_MENU_COPY = DESKTOP_UPDATE_COPY.menu;

/** First-row Update entry for the compact user menu (JOV-6683). */
export function buildDesktopUpdateMenuItem(
  state: DesktopUpdateViewState,
  openModal: () => void
): CommonDropdownItem[] {
  const entry =
    state.state === 'available'
      ? {
          label: UPDATE_MENU_COPY.updateToLabel(state.version),
          icon: ArrowDownToLine,
        }
      : state.state === 'downloading'
        ? {
            label: UPDATE_MENU_COPY.downloadingLabel(state.percent),
            icon: ArrowDownToLine,
          }
        : state.state === 'ready'
          ? { label: UPDATE_MENU_COPY.readyLabel, icon: RotateCcw }
          : state.state === 'error'
            ? { label: UPDATE_MENU_COPY.errorLabel, icon: CircleAlert }
            : null;
  if (!entry) return [];
  return [
    {
      type: 'action',
      id: 'desktop-update',
      label: entry.label,
      icon: entry.icon,
      onClick: openModal,
      className: ACCOUNT_MENU_ROW_CLASS,
    },
    {
      type: 'separator',
      id: 'sep-update',
      className: INSET_PANEL_SEPARATOR,
    },
  ];
}
