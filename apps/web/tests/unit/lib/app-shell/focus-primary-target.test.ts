// @vitest-environment jsdom
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { focusPrimaryTarget } from '@/lib/app-shell/focus-primary-target';
import {
  APP_SHELL_PRIMARY_FOCUS_TARGETS,
  PRIMARY_FOCUS_TARGET_ATTR,
} from '@/lib/app-shell/primary-focus-registry';

describe('focusPrimaryTarget', () => {
  beforeEach(() => {
    document.body.innerHTML = '';
  });

  afterEach(() => {
    document.body.innerHTML = '';
  });

  it('focuses a declared non-destructive target', () => {
    const input = document.createElement('textarea');
    input.setAttribute(
      PRIMARY_FOCUS_TARGET_ATTR,
      APP_SHELL_PRIMARY_FOCUS_TARGETS.chatComposerInput
    );
    document.body.append(input);

    expect(
      focusPrimaryTarget(
        document,
        APP_SHELL_PRIMARY_FOCUS_TARGETS.chatComposerInput
      )
    ).toBe(true);
    expect(document.activeElement).toBe(input);
  });

  it('never focuses destructive controls', () => {
    const button = document.createElement('button');
    button.setAttribute(
      PRIMARY_FOCUS_TARGET_ATTR,
      APP_SHELL_PRIMARY_FOCUS_TARGETS.chatComposerInput
    );
    button.setAttribute('data-destructive', 'true');
    document.body.append(button);

    expect(
      focusPrimaryTarget(
        document,
        APP_SHELL_PRIMARY_FOCUS_TARGETS.chatComposerInput
      )
    ).toBe(false);
    expect(document.activeElement).not.toBe(button);
  });

  it('skips text entry on coarse pointer by default', () => {
    vi.stubGlobal(
      'matchMedia',
      vi.fn().mockImplementation((query: string) => ({
        matches: query === '(pointer: coarse)',
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      }))
    );

    const input = document.createElement('textarea');
    input.setAttribute(
      PRIMARY_FOCUS_TARGET_ATTR,
      APP_SHELL_PRIMARY_FOCUS_TARGETS.chatComposerInput
    );
    document.body.append(input);

    expect(
      focusPrimaryTarget(
        document,
        APP_SHELL_PRIMARY_FOCUS_TARGETS.chatComposerInput
      )
    ).toBe(false);

    vi.unstubAllGlobals();
  });
});
