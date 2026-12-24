import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { InvisibleTurnstileState } from '@/components/atoms/InvisibleTurnstile';
import { EmailCodeAuthForm } from './EmailCodeAuthForm';

const sendVerificationOtp = vi.fn();
const widget = vi.hoisted(() => ({
  report: (_state: { status: string }) => {},
}));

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
    onStateChange,
  }: {
    onStateChange?: (state: { status: string }) => void;
  }) => {
    widget.report = state => onStateChange?.(state);
    return null;
  },
}));

beforeEach(() => {
  vi.clearAllMocks();
  sendVerificationOtp.mockResolvedValue({
    data: { success: true },
    error: null,
  });
});

describe('EmailCodeAuthForm when the bot check gives no token (JOV-17917)', () => {
  it.each<[string, InvisibleTurnstileState['status']]>([
    ['has not finished loading', 'loading'],
    ['fails to load or is blocked by an extension', 'error'],
    ['times out, as when Cloudflare is down', 'timeout'],
    ['expires', 'expired'],
    ['is not supported by the browser', 'unsupported'],
    ['has no site key', 'unconfigured'],
  ])('still sends the code when the check %s', async (_case, status) => {
    render(<EmailCodeAuthForm mode='sign-up' redirectUrl='/app' />);
    act(() => widget.report({ status }));
    fireEvent.change(screen.getByLabelText(/email/i), {
      target: { value: 'artist@example.com' },
    });
    fireEvent.submit(
      screen.getByLabelText(/email/i).closest('form') as HTMLFormElement
    );

    await waitFor(() => expect(sendVerificationOtp).toHaveBeenCalledTimes(1));
    expect(
      sendVerificationOtp.mock.calls[0]?.[0]?.fetchOptions?.headers?.[
        'x-jovie-bot-check'
      ]
    ).toBe(`jv-unverified:${status}`);
    await screen.findByText(/enter the code sent to/i);
  });
});
