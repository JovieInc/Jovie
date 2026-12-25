import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { useEffect } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { EmailCodeAuthForm } from './EmailCodeAuthForm';

const sendVerificationOtp = vi.fn();
const widget = vi.hoisted(() => ({ token: '' }));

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
vi.mock('@/components/atoms/InvisibleTurnstile', () => ({
  InvisibleTurnstile: ({
    onToken,
    onStateChange,
    resetSignal,
  }: {
    onToken: (token: string) => void;
    onStateChange?: (state: { status: string }) => void;
    resetSignal?: number;
  }) => {
    useEffect(() => {
      const token = `cf-token-${(resetSignal ?? 0) + 1}`;
      widget.token = token;
      onToken(token);
      onStateChange?.({ status: 'verified' });
    }, [onToken, onStateChange, resetSignal]);
    return null;
  },
}));

function header(callIndex: number): unknown {
  return sendVerificationOtp.mock.calls[callIndex]?.[0]?.fetchOptions
    ?.headers?.['x-jovie-bot-check'];
}

beforeEach(() => {
  vi.clearAllMocks();
  sendVerificationOtp.mockResolvedValue({
    data: { success: true },
    error: null,
  });
});

describe('EmailCodeAuthForm send-code bot check (JOV-17917)', () => {
  it('sends the Turnstile token and has a fresh one ready for a resend', async () => {
    render(<EmailCodeAuthForm mode='sign-in' redirectUrl='/app' />);
    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: 'artist@example.com' },
    });
    fireEvent.submit(
      screen.getByLabelText(/email/i).closest('form') as HTMLFormElement
    );

    await waitFor(() => expect(sendVerificationOtp).toHaveBeenCalledTimes(1));
    expect(header(0)).toBe('cf-token-1');
    await screen.findByText(/enter the code sent to/i);
    expect(widget.token).toBe('cf-token-2');
  });
});
