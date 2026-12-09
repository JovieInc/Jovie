import type { CommonDropdownSubmenu } from '@jovie/ui';
import { PanelsTopLeft } from 'lucide-react';
import { getPermittedAppShellWorkspaces } from '@/lib/app-shell/workspaces';
import { ACCOUNT_MENU_ROW_CLASS } from './account-menu-row';

export function buildWorkspaceMenu(
  currentWorkspaceId: string,
  canSwitchWorkspaces: boolean
): CommonDropdownSubmenu | undefined {
  const workspaces = getPermittedAppShellWorkspaces({
    isAdmin: canSwitchWorkspaces,
  });
  return workspaces.length > 1
    ? {
        type: 'submenu',
        id: 'workspace',
        label: 'Workspace',
        icon: PanelsTopLeft,
        className: ACCOUNT_MENU_ROW_CLASS,
        items: [
          {
            type: 'radio',
            id: 'workspace-choice',
            value: currentWorkspaceId,
            items: workspaces.map(({ id, label }) => ({
              id,
              label,
              value: id,
            })),
            onValueChange: id => {
              const workspace = workspaces.find(
                candidate => candidate.id === id
              );
              // Remount the server-owned shell when crossing workspaces.
              if (workspace && workspace.id !== currentWorkspaceId) {
                globalThis.location.assign(workspace.href);
              }
            },
          },
        ],
      }
    : undefined;
}
