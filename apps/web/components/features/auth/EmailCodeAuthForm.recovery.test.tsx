import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
} from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailCodeAuthForm } from './EmailCodeAuthForm';
import { expectedOtpSend } from './email-code-send.fixture';

const { sendOtp, verifyOtp, navigate } = vi.hoisted(() => ({
  sendOtp: vi.fn(),
  verifyOtp: vi.fn(),
  navigate: vi.fn(),
}));

vi.mock('@/lib/auth/client', () => ({
  authClient: {
    emailOtp: { sendVerificationOtp: sendOtp },
    signIn: { emailOtp: verifyOtp },
  },
}));
vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({ isLoaded: true, isSignedIn: false }),
}));
vi.mock('@/lib/analytics/signup-funnel-client', () => ({
  trackFunnelStep: vi.fn(),
}));
vi.mock('@/lib/error-tracking', () => ({ captureWarning: vi.fn() }));
vi.mock('@/lib/auth/same-document-redirect', () => ({
  isSameDocumentRedirect: () => false,
  startPostAuthHardNavigation: navigate,
}));
vi.mock('@/lib/utils/logger', () => ({ logger: { warn: vi.fn() } }));

const email = 'artist@example.com';

async function requestFirstCode() {
  sendOtp.mockResolvedValueOnce({ error: null });
  render(
    <EmailCodeAuthForm
      mode='sign-in'
      redirectUrl='/start'
      initialEmailAddress={email}
    />
  );
  await act(async () => {
    fireEvent.click(screen.getByRole('button', { name: /send sign-in code/i }));
  });
}

async function enterCode(code: string) {
  await act(async () => {
    fireEvent.change(screen.getByTestId('otp-autofill-input'), {
      target: { value: code },
    });
  });
}

async function resendCode() {
  await act(async () => {
    fireEvent.click(
      screen.getByRole('button', { name: 'Resend Verification Code' })
    );
  });
}

async function finishResendCooldown() {
  await act(async () => {
    await vi.advanceTimersByTimeAsync(30_000);
  });
}

beforeEach(() => {
  vi.resetAllMocks();
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
});

describe('EmailCodeAuthForm recovery', () => {
  it('lets the user retry verification after a transport failure without retyping the code', async () => {
    verifyOtp
      .mockRejectedValueOnce(new TypeError('Failed to fetch'))
      .mockResolvedValueOnce({ error: null });
    await requestFirstCode();
    await enterCode('123456');

    expect(screen.getByRole('alert')).toHaveTextContent(/could not verify/i);
    expect(navigate).not.toHaveBeenCalled();
    const retry = screen.getByRole('button', { name: 'Verify Code' });
    expect(retry).toBeEnabled();
    await act(async () => {
      fireEvent.click(retry);
    });

    expect(verifyOtp.mock.calls).toEqual([
      [{ email, otp: '123456' }],
      [{ email, otp: '123456' }],
    ]);
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(navigate).toHaveBeenCalledExactlyOnceWith('/start');
  });

  it('preserves the code draft and allows an immediate retry when resend fails', async () => {
    await requestFirstCode();
    await enterCode('123');
    await finishResendCooldown();
    sendOtp
      .mockResolvedValueOnce({ error: { status: 503 } })
      .mockResolvedValueOnce({ error: null });
    await resendCode();

    expect(screen.getByRole('alert')).toHaveTextContent(/could not send/i);
    expect(screen.getByTestId('otp-autofill-input')).toHaveValue('123');
    expect(
      screen.getByRole('button', { name: 'Resend Verification Code' })
    ).toBeEnabled();
    await resendCode();

    expect(sendOtp).toHaveBeenCalledTimes(3);
    expect(sendOtp).toHaveBeenLastCalledWith(expectedOtpSend(email));
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(verifyOtp).not.toHaveBeenCalled();
  });

  it('clears the old code draft once a fresh code has been sent', async () => {
    await requestFirstCode();
    await enterCode('123');
    await finishResendCooldown();
    sendOtp.mockResolvedValueOnce({ error: null });
    await resendCode();

    expect(sendOtp).toHaveBeenCalledTimes(2);
    expect(screen.getByTestId('otp-autofill-input')).toHaveValue('');
    expect(screen.getByRole('button', { name: 'Verify Code' })).toBeDisabled();
    expect(verifyOtp).not.toHaveBeenCalled();
  });
});
