import { describe, expect, it } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import {
  APP_SHELL_PRIMARY_FOCUS_TARGETS,
  resolveAppShellPrimaryFocusTarget,
} from './primary-focus-registry';

describe('resolveAppShellPrimaryFocusTarget', () => {
  it('maps chat routes to the composer input target', () => {
    expect(resolveAppShellPrimaryFocusTarget(APP_ROUTES.CHAT)).toBe(
      APP_SHELL_PRIMARY_FOCUS_TARGETS.chatComposerInput
    );
    expect(
      resolveAppShellPrimaryFocusTarget(`${APP_ROUTES.CHAT}/thread-1`)
    ).toBe(APP_SHELL_PRIMARY_FOCUS_TARGETS.chatComposerInput);
  });

  it('ignores non-chat shell routes until they declare a target', () => {
    expect(resolveAppShellPrimaryFocusTarget(APP_ROUTES.DASHBOARD)).toBeNull();
    expect(resolveAppShellPrimaryFocusTarget(APP_ROUTES.LIBRARY)).toBeNull();
  });

  it('strips query and hash before matching', () => {
    expect(
      resolveAppShellPrimaryFocusTarget(`${APP_ROUTES.CHAT}?panel=profile`)
    ).toBe(APP_SHELL_PRIMARY_FOCUS_TARGETS.chatComposerInput);
  });
});
