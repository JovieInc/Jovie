import {
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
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
vi.mock('@/components/atoms/InvisibleTurnstile', () => ({
  InvisibleTurnstile: () => null,
}));

beforeEach(() => {
  vi.clearAllMocks();
  sendVerificationOtp.mockResolvedValue({
    data: { success: true },
    error: null,
  });
});

describe('EmailCodeAuthForm when the phone drops the page (JOV-18361)', () => {
  it('comes back to the code, sends no second one, and keeps no code', async () => {
    const form = <EmailCodeAuthForm mode='sign-in' redirectUrl='/app' />;
    render(form);
    const email = screen.getByLabelText(/email/i);
    fireEvent.change(email, { target: { value: 'artist@example.com' } });
    fireEvent.submit(email.closest('form') as HTMLFormElement);
    await screen.findByText(/enter the code sent to/i);

    // The fan reads the mail, and the browser reloads the tab meanwhile.
    cleanup();
    render(form);
    expect(
      await screen.findByText(/enter the code sent to/i)
    ).toHaveTextContent('artist@example.com');
    await waitFor(() => expect(sendVerificationOtp).toHaveBeenCalledTimes(1));
    const kept = JSON.parse(
      sessionStorage.getItem('jovie:kept-step:sign-in-code') ?? '{}'
    );
    expect(Object.keys(kept)).toEqual(['email', 'until']);
  });
});
