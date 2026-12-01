import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { dispatchOnboardingAuthCta } from '@/lib/auth/onboarding-auth-cta-bridge';
import { EmailCodeAuthForm } from './EmailCodeAuthForm';

const sendVerificationOtp = vi.fn();

vi.mock('@/lib/auth/client', () => ({
  authClient: {
    emailOtp: {
      sendVerificationOtp: (...args: unknown[]) => sendVerificationOtp(...args),
    },
    signIn: { emailOtp: vi.fn() },
  },
}));

vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({ isLoaded: true, isSignedIn: false }),
}));

vi.mock('next/navigation', () => ({
  useSearchParams: () => new URLSearchParams(),
}));

vi.mock('@/lib/analytics/signup-funnel-client', () => ({
  trackFunnelStep: vi.fn(),
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

describe('EmailCodeAuthForm chat CTA (ONB-74)', () => {
  beforeEach(() => {
    sendVerificationOtp.mockReset();
  });

  it('sends OTP from an onboarding chat email CTA when acceptChatCta', async () => {
    sendVerificationOtp.mockResolvedValueOnce({
      data: { success: true },
      error: null,
    });
    render(
      <EmailCodeAuthForm mode='sign-up' redirectUrl='/start' acceptChatCta />
    );

    expect(
      dispatchOnboardingAuthCta({
        kind: 'email',
        email: 'chat@example.com',
      })
    ).toBe(true);

    await waitFor(() =>
      expect(sendVerificationOtp).toHaveBeenCalledWith(
        expect.objectContaining({ email: 'chat@example.com' })
      )
    );
    expect(
      document.querySelector('[data-auth-email-code-step="code"]')
    ).toBeTruthy();
  });

  it('honors send-code CTA with empty email (honest empty error, ONB-76)', async () => {
    const { findByText } = render(
      <EmailCodeAuthForm mode='sign-up' redirectUrl='/start' acceptChatCta />
    );

    expect(dispatchOnboardingAuthCta({ kind: 'send-code' })).toBe(true);
    expect(await findByText('Enter your email address.')).toBeTruthy();
    expect(sendVerificationOtp).not.toHaveBeenCalled();
  });

  it('marks Send as the onboarding primary CTA for Reply-composer clearance (ONB-94)', async () => {
    render(
      <EmailCodeAuthForm mode='sign-up' redirectUrl='/start' acceptChatCta />
    );
    const send = await screen.findByRole('button', {
      name: 'Send sign-in code',
    });
    expect(send).toHaveAttribute('data-onboarding-auth-primary-cta');
  });
});
