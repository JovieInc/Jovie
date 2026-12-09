import { describe, expect, it } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import {
  APP_SHELL_WORKSPACES,
  getPermittedAppShellWorkspaces,
} from '@/lib/app-shell/workspaces';
import { buildWorkspaceSwitcherSubmenu } from './account-menu-workspace-switcher';

describe('buildWorkspaceSwitcherSubmenu', () => {
  it('returns null when the viewer only has one workspace', () => {
    expect(
      buildWorkspaceSwitcherSubmenu({
        permittedWorkspaces: getPermittedAppShellWorkspaces({ isAdmin: false }),
        pathname: APP_ROUTES.DASHBOARD,
      })
    ).toBeNull();
  });

  it('lists permitted workspaces for admins', () => {
    const submenu = buildWorkspaceSwitcherSubmenu({
      permittedWorkspaces: getPermittedAppShellWorkspaces({ isAdmin: true }),
      pathname: APP_ROUTES.DASHBOARD,
    });
    expect(submenu?.type).toBe('submenu');
    expect(submenu && 'items' in submenu ? submenu.items : []).toHaveLength(
      APP_SHELL_WORKSPACES.length
    );
  });
});
