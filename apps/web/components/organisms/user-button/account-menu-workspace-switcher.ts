import type { CommonDropdownItem } from '@jovie/ui';
import { LayoutGrid } from 'lucide-react';
import type { CanonicalAppShellWorkspace } from '@/lib/app-shell/workspaces';
import { getCurrentAppShellWorkspace } from '@/lib/app-shell/workspaces';
import styles from './account-menu.module.css';
import {
  ACCOUNT_MENU_LABELS,
  ACCOUNT_MENU_ROW_CLASS,
} from './account-menu-row';

export function buildWorkspaceSwitcherSubmenu(input: {
  readonly permittedWorkspaces: readonly CanonicalAppShellWorkspace[];
  readonly pathname: string | null;
}): CommonDropdownItem | null {
  if (input.permittedWorkspaces.length < 2) return null;

  const currentWorkspace = getCurrentAppShellWorkspace(input.pathname);

  return {
    type: 'submenu',
    contentClassName: styles.surface,
    id: 'switch-workspace',
    label: ACCOUNT_MENU_LABELS.switchWorkspace,
    icon: LayoutGrid,
    className: ACCOUNT_MENU_ROW_CLASS,
    items: input.permittedWorkspaces.map(workspace => {
      const isCurrent = workspace.id === currentWorkspace.id;
      return {
        type: 'action' as const,
        id: `workspace-${workspace.id}`,
        label: workspace.label,
        selected: isCurrent,
        disabled: isCurrent,
        onClick: () => {
          if (!isCurrent) {
            window.location.assign(workspace.href);
          }
        },
        closeOnSelect: !isCurrent,
        className: ACCOUNT_MENU_ROW_CLASS,
      };
    }),
  };
}
