import { describe, expect, it, vi } from 'vitest';

const { loadFinishedPage, resolveUserState } = vi.hoisted(() => ({
  loadFinishedPage: vi.fn(),
  resolveUserState: vi.fn().mockResolvedValue({
    state: 'UNAUTHENTICATED',
    redirectTo: '/signin',
  }),
}));

vi.mock('next/navigation', () => ({
  redirect: (path: string) => {
    throw new Error(`redirect:${path}`);
  },
}));
vi.mock('@/lib/auth/gate', () => ({ resolveUserState }));
vi.mock('@/lib/onboarding/finished-page.server', () => ({ loadFinishedPage }));

import StartPage from './page';

describe('the finished page, /start?resume=profile-ready (JOV-17962)', () => {
  const open = () =>
    StartPage({ searchParams: Promise.resolve({ resume: 'profile-ready' }) });

  it('shows a finished account its page instead of sending it to the app', async () => {
    resolveUserState.mockResolvedValueOnce({
      state: 'ACTIVE',
      clerkUserId: 'user',
      dbUserId: 'app-user',
    });
    loadFinishedPage.mockResolvedValueOnce({ preview: {}, live: true });
    expect((await open()).props).toMatchObject({
      live: true,
      doneHref: '/app/chat?from=onboarding&panel=profile',
    });
    expect(loadFinishedPage).toHaveBeenCalledWith('app-user');
  });

  it('asks a signed-out visitor to sign in and come back', async () => {
    await expect(open()).rejects.toThrow(
      'redirect:/signin?redirect_url=%2Fstart%3Fresume%3Dprofile-ready'
    );
  });

  it('keeps the usual routing when there is no page to show', async () => {
    resolveUserState.mockResolvedValueOnce({
      state: 'ACTIVE',
      clerkUserId: 'user',
      dbUserId: 'app-user',
    });
    loadFinishedPage.mockResolvedValueOnce(null);
    await expect(open()).rejects.toThrow('redirect:/app');
  });
});
