import { expect, type Locator, type Page, type Route } from '@playwright/test';
import { openAuthEmailStep } from './auth-email-step';
import { recordPlaywrightSensitiveValues } from './vercel-preview';

/** Refill a controlled field until React hydration retains it and enables submit. */
export async function fillControlledInputUntilEnabled(
  input: Locator,
  submit: Locator,
  value: string,
  timeout = 30_000
): Promise<void> {
  await expect
    .poll(
      async () => {
        await input.fill(value);
        return (
          (await input.inputValue()) === value && (await submit.isEnabled())
        );
      },
      { timeout, intervals: [100, 250, 500] }
    )
    .toBe(true);
}

export interface BetterAuthEmailOtpPreparation {
  submit(): Promise<{ betterAuthUserId: string }>;
  dispose(): Promise<void>;
}

export interface BetterAuthEmailOtpOptions {
  readonly email: string;
  readonly entryPath:
    | 'current-setup'
    | '/signup'
    | '/signin'
    | `/signup?${string}`
    | `/signin?${string}`
    | `/start?${string}`;
  readonly recovery?: {
    readonly initialEmail: string;
    readonly lockedHandle?: string;
    readonly resendCode?: boolean;
  };
  readonly beforeResponseFulfill?: (betterAuthUserId: string) => Promise<void>;
  readonly resolveOtp?: (request: {
    readonly email: string;
    readonly startedAtMs: number;
    readonly timeoutMs: number;
  }) => Promise<string>;
  readonly timeout?: number;
}

/**
 * Prepare the visible Better Auth email-OTP flow while withholding only the
 * verification response. Callers can finish run-owned DB preparation before
 * the browser receives its real session cookie, without replacing auth.
 */
export async function prepareBetterAuthEmailOtp(
  page: Page,
  options: BetterAuthEmailOtpOptions
): Promise<BetterAuthEmailOtpPreparation> {
  const timeout = options.timeout ?? 30_000;
  if (options.entryPath === 'current-setup') {
    await expect(page).toHaveURL(url => url.pathname === '/start');
    await expect(page.getByTestId('onboarding-step-headline')).toHaveText(
      'Save your page'
    );
  } else {
    await page.goto(options.entryPath, {
      waitUntil: 'domcontentloaded',
      timeout: 60_000,
    });
  }

  const reloadStep = async (title: string) => {
    await page.reload({ waitUntil: 'domcontentloaded' });
    await expect(page.getByTestId('onboarding-step-headline')).toHaveText(
      title,
      { timeout }
    );
    await expect(page.getByTestId('onboarding-step-back')).toBeVisible();
    await expect(page.getByTestId('onboarding-composer-dock')).toHaveCount(0);
  };
  const resumeSetup = options.recovery?.lockedHandle;
  if (resumeSetup) {
    await reloadStep('Save your page');
    await expect(
      page.getByText('jov.ie/' + resumeSetup, { exact: true }).first()
    ).toBeVisible();
    await expect(
      page.getByRole('heading', { name: /^(Claim|Reserve) @/ })
    ).toHaveCount(0);
  }
  await openAuthEmailStep(page, timeout);
  if (resumeSetup) await reloadStep('What’s your email?');
  const inSetup =
    options.entryPath === 'current-setup' ||
    options.entryPath.startsWith('/start?');
  const emailInput = page.getByRole('textbox', { name: 'Email', exact: true });
  const emailSubmitButton = page.getByRole('button', {
    name: inSetup ? 'Send Code' : 'Send sign-in code',
    exact: true,
  });
  await fillControlledInputUntilEnabled(
    emailInput,
    emailSubmitButton,
    options.recovery?.initialEmail ?? options.email,
    timeout
  );
  let otpRequestedAtMs = Date.now();
  await emailSubmitButton.click();
  await expect(page.locator('[data-auth-email-code-step="code"]')).toBeVisible({
    timeout,
  });

  if (options.recovery) {
    if (resumeSetup) await reloadStep('Check your email');
    const changeEmail = inSetup
      ? page.getByRole('button', { name: 'Back', exact: true })
      : page.getByRole('button', { name: 'Change email', exact: true });
    await changeEmail.click();
    await expect(
      page.locator('[data-auth-email-code-step="email"]')
    ).toBeVisible({ timeout });
    await fillControlledInputUntilEnabled(
      emailInput,
      emailSubmitButton,
      options.email,
      timeout
    );
    otpRequestedAtMs = Date.now();
    await emailSubmitButton.click();
    await expect(
      page.locator('[data-auth-email-code-step="code"]')
    ).toBeVisible({ timeout });

    if (options.recovery.resendCode) {
      const resendButton = inSetup
        ? page.getByRole('button', { name: /^Send a new code/ })
        : page.getByRole('button', { name: 'Resend Verification Code' });
      await expect(resendButton).toBeVisible({ timeout: 35_000 });
      await expect(resendButton).toBeEnabled({ timeout: 35000 });
      const resendResponse = page.waitForResponse(
        response =>
          response.request().method() === 'POST' &&
          new URL(response.url()).pathname.endsWith(
            '/email-otp/send-verification-otp'
          ),
        { timeout }
      );
      otpRequestedAtMs = Date.now();
      await resendButton.click();
      expect((await resendResponse).ok()).toBeTruthy();
    }
  }

  const signInRoute = '**/api/auth/sign-in/email-otp';
  let betterAuthUserId: string | null = null;
  let settled = false;
  let settlePreparation: (error: Error | null) => void = () => undefined;
  const preparationResult = new Promise<Error | null>(resolve => {
    settlePreparation = resolve;
  });

  const routeHandler = async (route: Route): Promise<void> => {
    let response: Awaited<ReturnType<Route['fetch']>> | null = null;
    let body: string | null = null;
    let preparationError: Error | null = null;

    try {
      response = await route.fetch();
      body = await response.text();
      if (response.status() !== 200) {
        throw new Error(
          `Better Auth email-OTP sign-in returned ${response.status()}`
        );
      }

      const payload = JSON.parse(body) as { user?: { id?: string } };
      betterAuthUserId = payload.user?.id ?? null;
      if (!betterAuthUserId) {
        throw new Error('Better Auth email-OTP response omitted the user id');
      }
      await options.beforeResponseFulfill?.(betterAuthUserId);
    } catch (error) {
      preparationError =
        error instanceof Error ? error : new Error(String(error));
    }

    try {
      if (response && body !== null) {
        await route.fulfill({ response, body });
      } else {
        await route.abort();
      }
    } catch (error) {
      preparationError ??=
        error instanceof Error ? error : new Error(String(error));
    }

    if (!settled) {
      settled = true;
      settlePreparation(preparationError);
    }
  };

  await page.route(signInRoute, routeHandler);

  return {
    async submit() {
      const otp = options.resolveOtp
        ? await options.resolveOtp({
            email: options.email,
            startedAtMs: otpRequestedAtMs,
            timeoutMs: timeout,
          })
        : '424242';
      if (!/^\d{6}$/u.test(otp)) {
        throw new Error(
          'Better Auth email-OTP resolver returned an invalid code'
        );
      }
      if (options.resolveOtp) recordPlaywrightSensitiveValues([otp]);
      await page
        .getByLabel('Digit 1 of 6', { exact: true })
        .pressSequentially(otp);
      let preparationTimer: ReturnType<typeof setTimeout> | undefined;
      const preparationError = await Promise.race([
        preparationResult,
        new Promise<Error>(resolve => {
          preparationTimer = setTimeout(
            () =>
              resolve(
                new Error(
                  'Better Auth email-OTP request did not reach the preparation barrier'
                )
              ),
            timeout
          );
        }),
      ]);
      if (preparationTimer) clearTimeout(preparationTimer);
      if (preparationError) throw preparationError;
      if (!betterAuthUserId) {
        throw new Error('Better Auth sign-in did not expose a user id');
      }
      return { betterAuthUserId };
    },
    async dispose() {
      await page.unroute(signInRoute, routeHandler);
    },
  };
}
