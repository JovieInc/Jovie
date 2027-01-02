import { fireEvent, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';
import { submitCode } from '@/components/features/auth/email-code-send.fixture';
import { renderWithQueryClient } from '@/tests/utils/test-utils';
import { OnboardingSaveStep } from './OnboardingSaveStep';
import { savePreview } from './onboardingChatHelpers';

const { sendVerificationOtp, verifyOtp } = vi.hoisted(() => ({
  sendVerificationOtp: vi.fn(),
  verifyOtp: vi.fn(),
}));

vi.mock('@/lib/auth/client', () => ({
  authClient: {
    emailOtp: { sendVerificationOtp },
    signIn: { social: vi.fn(), emailOtp: verifyOtp },
    oneTap: vi.fn(),
    $store: { notify: vi.fn() },
  },
  isGoogleOneTapConfigured: () => false,
}));
vi.mock('@/hooks/useClerkSafe', () => ({
  useAuthSafe: () => ({ isLoaded: true, isSignedIn: false }),
}));
vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
  useSearchParams: () => new URLSearchParams(),
}));
vi.mock('./OnboardingLiveStep', () => ({ OnboardingPagePreview: () => null }));
vi.mock('@/lib/tracking/json-beacon', () => ({ postJsonBeacon: vi.fn() }));

/** The real sign-in shell, which remounts the form between setup steps. */
async function askForCode() {
  sessionStorage.setItem(
    'save-page:setup:noravale',
    JSON.stringify({ step: 'email' })
  );
  renderWithQueryClient(
    <OnboardingSaveStep
      flowId='setup'
      accessKind='waitlist'
      preview={savePreview('noravale', null, 'Nora Vale')}
      editAddress={vi.fn()}
    />
  );
  const input = screen.getByRole('textbox');
  fireEvent.change(input, { target: { value: 'artist@example.com' } });
  fireEvent.submit(input.closest('form') as HTMLFormElement);
  await waitFor(() => expect(sendVerificationOtp).toHaveBeenCalledTimes(1));
  await screen.findByRole('heading', { name: 'Check your email' });
}

const resend = () => screen.getByRole('button', { name: /new code/i });

beforeEach(() => {
  vi.clearAllMocks();
  sessionStorage.clear();
});

it('says the code is late, and offers another at once, when the send was not confirmed (JOV-17917)', async () => {
  sendVerificationOtp.mockResolvedValueOnce({
    data: null,
    error: { status: 503, code: 'OTP_SEND_UNCONFIRMED' },
  });
  await askForCode();
  expect(screen.getAllByText(/taking longer than usual/i)).toHaveLength(1);
  expect(screen.queryByText(/We sent a code/)).toBeNull();
  expect(resend()).toBeEnabled();
});

it('replaces an old wrong-code message when the next send is not confirmed', async () => {
  sendVerificationOtp.mockResolvedValue({
    data: null,
    error: { status: 503, code: 'OTP_SEND_UNCONFIRMED' },
  });
  await askForCode();
  verifyOtp.mockResolvedValueOnce({
    data: null,
    error: { status: 400, code: 'INVALID_OTP' },
  });
  await submitCode('123456');
  expect(await screen.findByText(/didn’t match/)).toBeVisible();
  fireEvent.click(resend());
  await waitFor(() => expect(sendVerificationOtp).toHaveBeenCalledTimes(2));
  expect(await screen.findByText(/taking longer than usual/i)).toBeVisible();
  expect(screen.queryByText(/didn’t match/)).toBeNull();
});

it('says the code was sent, and waits before another, when it was', async () => {
  sendVerificationOtp.mockResolvedValueOnce({ data: {}, error: null });
  await askForCode();
  expect(screen.getByText(/We sent a code to/)).toBeVisible();
  await waitFor(() => expect(resend()).toBeDisabled());
});
