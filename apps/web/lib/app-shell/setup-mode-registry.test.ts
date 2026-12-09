import { describe, expect, it } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import {
  APP_SHELL_SETUP_MODE_FLAGS,
  isAppShellSetupModePath,
  resolveAppShellSetupMode,
} from './setup-mode-registry';

describe('app shell setup mode', () => {
  it('matches the setup route and nested paths', () => {
    expect(isAppShellSetupModePath(APP_ROUTES.SETUP)).toBe(true);
    expect(isAppShellSetupModePath(`${APP_ROUTES.SETUP}/step-handle`)).toBe(
      true
    );
    expect(isAppShellSetupModePath(`${APP_ROUTES.SETUP}?panel=help`)).toBe(
      true
    );
  });

  it('ignores other shell routes', () => {
    expect(isAppShellSetupModePath(APP_ROUTES.DASHBOARD)).toBe(false);
    expect(isAppShellSetupModePath(APP_ROUTES.START)).toBe(false);
    expect(isAppShellSetupModePath(null)).toBe(false);
  });

  it('returns registry-backed chrome flags on setup routes', () => {
    expect(resolveAppShellSetupMode(APP_ROUTES.SETUP)).toEqual(
      APP_SHELL_SETUP_MODE_FLAGS
    );
    expect(resolveAppShellSetupMode(APP_ROUTES.LIBRARY)).toBeNull();
  });
});
