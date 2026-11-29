import { describe, expect, it, vi } from 'vitest';

const { redirect } = vi.hoisted(() => ({
  redirect: vi.fn((path: string) => {
    throw new Error(`NEXT_REDIRECT ${path}`);
  }),
}));

vi.mock('next/navigation', () => ({ redirect }));

describe('/voice while voice cloning is not built', () => {
  it('sends visitors to the homepage instead of promising cloning', async () => {
    const { default: VoiceLandingPage, metadata } = await import(
      '@/app/(marketing)/voice/page'
    );
    expect(() => VoiceLandingPage()).toThrow('NEXT_REDIRECT /');
    expect(redirect).toHaveBeenCalledWith('/');
    expect(metadata.robots).toEqual({ index: false, follow: false });
  });
});
