import { describe, expect, it } from 'vitest';
import {
  getAuthShellCallbackUrl,
  getAuthShellErrorCallbackUrl,
  getAuthShellNewUserCallbackUrl,
} from '@/lib/auth/auth-shell-callbacks';

describe('auth-shell-callbacks', () => {
  it('returns mode-aware callback and start URLs', () => {
    expect(getAuthShellCallbackUrl('sign-up')).toBe('/signup');
    expect(getAuthShellCallbackUrl('sign-in')).toBe('/signin');
    expect(getAuthShellNewUserCallbackUrl()).toBe('/start');
  });

  it('builds an oauth_failed error callback preserving search params', () => {
    const params = new URLSearchParams('handle=daftpunk');
    const href = getAuthShellErrorCallbackUrl(
      'sign-up',
      '/auth/callback?state=abc',
      params
    );
    expect(href).toContain('/signup');
    expect(href).toContain('error=oauth_failed');
    expect(href).toContain('auth_state=abc');
  });
});
