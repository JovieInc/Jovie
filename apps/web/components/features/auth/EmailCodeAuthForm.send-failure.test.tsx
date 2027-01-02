import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { trackFunnelStep } from '@/lib/analytics/signup-funnel-client';
import { EmailCodeAuthForm } from './EmailCodeAuthForm';
import { submitEmail } from './email-code-send.fixture';

const sendVerificationOtp = vi.hoisted(() => vi.fn());

vi.mock('@/lib/auth/client', () => ({
  authClient: {
    emailOtp: { sendVerificationOtp },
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
  trackSetupOnce: vi.fn(),
}));
vi.mock('@/lib/utils/logger', () => ({
  logger: { warn: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

function currentStep() {
  return document
    .querySelector('[data-auth-email-code-step]')
    ?.getAttribute('data-auth-email-code-step');
}

async function sendFailsWith(error: { status: number; code: string }) {
  sendVerificationOtp.mockResolvedValueOnce({ data: null, error });
  render(<EmailCodeAuthForm mode='sign-up' redirectUrl='/start' />);
  await submitEmail();
  await waitFor(() => expect(sendVerificationOtp).toHaveBeenCalledTimes(1));
}

describe('EmailCodeAuthForm when the code email fails (JOV-17917)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('opens the code step when the code may still arrive', async () => {
    await sendFailsWith({ status: 503, code: 'OTP_SEND_UNCONFIRMED' });
    const message = await screen.findByText(/taking longer than usual/i);
    expect(message.textContent).toBe(
      'Your code is taking longer than usual. Check your email, or send a new one.'
    );
    await waitFor(() => expect(currentStep()).toBe('code'));
    expect(screen.getByText(/enter the code for/i)).toBeVisible();
    expect(screen.queryByText(/code sent to/i)).toBeNull();
    expect(trackFunnelStep).toHaveBeenCalledWith(
      expect.objectContaining({
        outcome: 'error',
        reason: 'otp_send_unconfirmed',
      })
    );
  });

  it('says the code was sent once a second send is confirmed', async () => {
    await sendFailsWith({ status: 503, code: 'OTP_SEND_UNCONFIRMED' });
    sendVerificationOtp.mockResolvedValueOnce({ data: {}, error: null });
    fireEvent.click(
      await screen.findByRole('button', { name: /resend verification code/i })
    );
    expect(await screen.findByText(/enter the code sent to/i)).toBeVisible();
    expect(screen.queryByText(/taking longer than usual/i)).toBeNull();
  });

  it('stays on the email step when the code email failed', async () => {
    await sendFailsWith({ status: 503, code: 'OTP_NOT_SENT' });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).not.toBe('');
    expect(currentStep()).not.toBe('code');
  });
});
