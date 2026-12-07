// @vitest-environment jsdom
import { cleanup, render, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import NativeCompletePage from './page';

const { completeAuth, readPasskey } = vi.hoisted(() => ({
  completeAuth: vi.fn(),
  readPasskey: vi.fn(),
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/desktop/native-complete', () => ({
  completeDesktopNativeAuth: completeAuth,
}));

vi.mock('@/lib/desktop/electron-bridge', () => ({
  consumeDesktopAuthCompletion: vi.fn(),
  getDesktopPasskeyState: readPasskey,
  setDesktopPasskeyState: vi.fn(),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  localStorage.clear();
  vi.resetAllMocks();
});

describe('the Mac sign-in completion page', () => {
  it('opens fresh-account onboarding in a new document after the session exchange', async () => {
    const replace = vi.fn();
    vi.stubGlobal('location', {
      href: 'https://staging.jov.ie/auth/native-complete?flow=signup',
      replace,
    });
    completeAuth.mockResolvedValue({ returnTo: '/start?fresh_signup=true' });
    readPasskey.mockResolvedValue({ available: false });

    render(<NativeCompletePage />);

    await waitFor(() =>
      expect(replace).toHaveBeenCalledExactlyOnceWith(
        '/start?fresh_signup=true'
      )
    );
  });

  it('opens a fresh document when an already-completed sign-in is recovered', async () => {
    const replace = vi.fn();
    vi.stubGlobal('location', {
      href: 'https://staging.jov.ie/auth/native-complete?flow=recovered',
      replace,
    });
    localStorage.setItem('jovie.desktopAuth.returnTo', '/app/settings');
    completeAuth.mockRejectedValue(new Error('missing-auth-completion'));
    const fetchReturn = vi.fn().mockResolvedValue({
      ok: true,
      url: 'https://staging.jov.ie/app/settings',
    });
    vi.stubGlobal('fetch', fetchReturn);

    render(<NativeCompletePage />);

    await waitFor(() =>
      expect(replace).toHaveBeenCalledExactlyOnceWith('/app/settings')
    );
    expect(fetchReturn).toHaveBeenCalledWith('/app/settings', {
      cache: 'no-store',
      credentials: 'same-origin',
      redirect: 'follow',
    });
  });
});
