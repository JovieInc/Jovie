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
