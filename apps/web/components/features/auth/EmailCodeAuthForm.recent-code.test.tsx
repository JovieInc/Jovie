import { render, screen, waitFor } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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

describe('EmailCodeAuthForm when no new code was sent (JOV-17917)', () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it('opens the code step when the newest code still works', async () => {
    await sendFailsWith({ status: 429, code: 'RECENT_CODE_STILL_VALID' });
    const message = await screen.findByText(/use the newest one/i);
    expect(message.textContent).toBe(
      'We already sent you a code. Use the newest one in your email.'
    );
    await waitFor(() => expect(currentStep()).toBe('code'));
  });

  it('stays on the email step when the code email failed', async () => {
    await sendFailsWith({ status: 503, code: 'OTP_NOT_SENT' });
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).not.toBe('');
    expect(currentStep()).not.toBe('code');
  });
});
