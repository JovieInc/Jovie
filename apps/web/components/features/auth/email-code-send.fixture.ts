import { fireEvent, screen } from '@testing-library/react';
export async function submitEmail() {
  fireEvent.change(screen.getByLabelText(/email/i), {
    target: { value: 'artist@example.com' },
  });
  fireEvent.submit(
    screen.getByLabelText(/email/i).closest('form') as HTMLFormElement
  );
}
export async function submitCode(code: string) {
  fireEvent.change(screen.getByTestId('otp-autofill-input'), {
    target: { value: code },
  });
}

/**
 * Expected \`sendVerificationOtp\` arguments in jsdom tests, where no
 * Turnstile site key is configured so the bot-check header carries the
 * \`unconfigured\` marker (JOV-17917).
 */
export function expectedOtpSend(email: string) {
  return {
    email,
    type: 'sign-in',
    fetchOptions: {
      headers: { 'x-jovie-bot-check': 'jv-unverified:unconfigured' },
    },
  };
}

export function setupAuth(
  page: import('./save-page-auth').SavePageAuth['page']
): import('./save-page-auth').SavePageAuth {
  return {
    page,
    openEmail: () => undefined,
    sent: () => undefined,
    providerFailed: () => undefined,
    wrong: () => undefined,
    start: () => true,
    complete: () => undefined,
  };
}
