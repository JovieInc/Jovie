import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { usePathname, useRouter } from 'next/navigation';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { APP_ROUTES } from '@/constants/routes';
import { useSequentialShortcuts } from '@/hooks/useSequentialShortcuts';
import {
  APP_SHELL_PRIMARY_FOCUS_TARGETS,
  PRIMARY_FOCUS_TARGET_ATTR,
} from '@/lib/app-shell/primary-focus-registry';
import { useAppShellPrimaryFocus } from '@/lib/app-shell/useAppShellPrimaryFocus';

vi.mock('next/navigation', () => ({
  usePathname: vi.fn(),
  useRouter: vi.fn(),
}));

const mockPush = vi.fn();
const mockUsePathname = vi.mocked(usePathname);

function ShellPrimaryFocusHarness({
  pathname,
}: Readonly<{ pathname: string }>) {
  mockUsePathname.mockReturnValue(pathname);
  useAppShellPrimaryFocus();
  useSequentialShortcuts();
  return (
    <textarea
      aria-label='Chat Message Input'
      {...{
        [PRIMARY_FOCUS_TARGET_ATTR]:
          APP_SHELL_PRIMARY_FOCUS_TARGETS.chatComposerInput,
      }}
    />
  );
}

function fireKey(key: string) {
  act(() => {
    fireEvent.keyDown(window, { key, bubbles: true });
  });
}

describe('useAppShellPrimaryFocus guardrail', () => {
  beforeEach(() => {
    vi.mocked(useRouter).mockReturnValue({
      push: mockPush,
      replace: vi.fn(),
      refresh: vi.fn(),
      back: vi.fn(),
      forward: vi.fn(),
      prefetch: vi.fn(),
      bfcacheId: '0',
    });
    mockPush.mockImplementation((href: string) => {
      mockUsePathname.mockReturnValue(
        typeof href === 'string' ? href.split('?')[0] : href
      );
    });
    Object.defineProperty(window, 'matchMedia', {
      configurable: true,
      writable: true,
      value: vi.fn().mockImplementation((query: string) => ({
        matches: query === '(pointer: fine)',
        media: query,
        addEventListener: vi.fn(),
        removeEventListener: vi.fn(),
        addListener: vi.fn(),
        removeListener: vi.fn(),
        dispatchEvent: vi.fn(),
      })),
    });
  });

  afterEach(() => {
    vi.clearAllMocks();
  });

  it('focuses the chat composer after G then T shell navigation', async () => {
    mockUsePathname.mockReturnValue(APP_ROUTES.LIBRARY);

    const { rerender } = render(
      <ShellPrimaryFocusHarness pathname={APP_ROUTES.LIBRARY} />
    );

    fireKey('g');
    fireKey('t');

    expect(mockPush).toHaveBeenCalledWith(APP_ROUTES.CHAT);

    rerender(<ShellPrimaryFocusHarness pathname={APP_ROUTES.CHAT} />);

    const composer = screen.getByLabelText('Chat Message Input');
    await waitFor(() => {
      expect(document.activeElement).toBe(composer);
    });
  });
});
