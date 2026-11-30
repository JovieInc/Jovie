import { expect, type Route, test } from '@playwright/test';

test.use({
  storageState: { cookies: [], origins: [] },
  serviceWorkers: 'block',
});

interface IntakePayload {
  readonly waitlist: { readonly primarySocialUrl: string };
  readonly metadata: {
    readonly requestedHandle: string;
    readonly currentWorkflow: string;
    readonly biggestBlocker: string;
    readonly launchGoal: string;
  };
  readonly transcript: readonly {
    readonly questionId: string;
    readonly answer: string | null;
    readonly skipped: boolean;
  }[];
}

// Real form interactions over intercepted HTTP responses, not persistence proof.
for (const viewport of [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
]) {
  test(`intake retries a real 429 with one revised answer at ${viewport.width}px`, async ({
    page,
  }, testInfo) => {
    const submissions: IntakePayload[] = [];
    const pending: { request?: Route } = {};
    const consoleErrors: { message: string; url: string }[] = [];
    const pageErrors: string[] = [];
    const httpErrors: { path: string; status: number }[] = [];
    page.on('console', message => {
      if (message.type() === 'error')
        consoleErrors.push({
          message: message.text(),
          url: message.location().url,
        });
    });
    page.on('pageerror', error => pageErrors.push(error.message));
    page.on('response', response => {
      if (response.status() >= 400)
        httpErrors.push({
          path: new URL(response.url()).pathname,
          status: response.status(),
        });
    });
    await page.route('**/api/onboarding/intake', async request => {
      expect(request.request().method()).toBe('POST');
      submissions.push(request.request().postDataJSON() as IntakePayload);
      if (submissions.length === 1) {
        await request.fulfill({
          status: 429,
          json: {
            success: false,
            outcome: 'rate_limited',
            code: 'rate_limited',
            error: 'Too many onboarding attempts. Please try again in 1 hour.',
          },
        });
      } else {
        expect(submissions).toHaveLength(2);
        pending.request = request;
      }
    });
    await page.setViewportSize(viewport);
    const response = await page.goto('/renders/onboarding/intake-retry');
    expect(response?.status()).toBe(200);
    const answer = async (value: string) => {
      await page.getByRole('textbox').fill(value);
      await page.getByRole('button', { name: 'Send answer' }).click();
    };
    await answer('artist');
    await answer('https://instagram.com/artist');
    await page.getByRole('button', { name: 'Skip' }).click();
    await page.getByRole('button', { name: 'Skip' }).click();
    await answer('A new single rollout');
    await answer('Keeping assets organized');
    await page.getByRole('textbox').fill('Reach more listeners');
    expect(submissions).toHaveLength(0);
    const firstResponse = page.waitForResponse(
      result => new URL(result.url()).pathname === '/api/onboarding/intake'
    );
    await page.getByRole('button', { name: 'Save request' }).click();
    expect((await firstResponse).status()).toBe(429);
    await expect(
      page.getByRole('heading', { name: 'Give it a moment' })
    ).toBeVisible();
    await page.getByRole('button', { name: 'Try again' }).click();
    const goal = page.getByRole('textbox', {
      name: 'What would make Jovie obviously useful for you this quarter?',
    });
    await expect(goal).toBeVisible();
    expect(submissions).toHaveLength(1);
    const revised = 'Reach listeners with a clear launch plan';
    await goal.fill(revised);
    await page.getByRole('button', { name: 'Save request' }).click();
    await expect.poll(() => submissions.length).toBe(2);
    await expect(
      page.getByRole('button', { name: 'Save request' })
    ).toBeDisabled();
    const transcript = page
      .getByTestId('onboarding-intake-retry')
      .locator('[aria-live="polite"]');
    await expect(
      transcript.getByText('Reach more listeners', { exact: true })
    ).toHaveCount(0);
    await expect(transcript.getByText(revised, { exact: true })).toHaveCount(1);
    expect(submissions[1].metadata).toEqual({
      requestedHandle: 'artist',
      currentWorkflow: 'A new single rollout',
      biggestBlocker: 'Keeping assets organized',
      launchGoal: revised,
    });
    expect(submissions[1].waitlist).toEqual(submissions[0].waitlist);
    expect(submissions[1].waitlist.primarySocialUrl).toBe(
      'https://instagram.com/artist'
    );
    expect(
      submissions[1].transcript.filter(
        entry => entry.questionId === 'launchGoal'
      )
    ).toEqual([expect.objectContaining({ answer: revised, skipped: false })]);
    expect(
      submissions[1].transcript.filter(
        entry => entry.questionId !== 'launchGoal'
      )
    ).toEqual(
      submissions[0].transcript.filter(
        entry => entry.questionId !== 'launchGoal'
      )
    );
    await testInfo.attach(`intake-retry-pending-${viewport.width}.png`, {
      body: await page.screenshot({ fullPage: true }),
      contentType: 'image/png',
    });
    expect(pending.request).toBeDefined();
    await pending.request?.fulfill({
      json: { success: true, outcome: 'already_waitlisted' },
    });
    await expect(
      page.getByRole('heading', { name: 'Request Saved' })
    ).toBeVisible();
    expect(submissions).toHaveLength(2);
    expect(pageErrors).toEqual([]);
    expect(httpErrors).toEqual([
      { path: '/api/onboarding/intake', status: 429 },
    ]);
    expect(consoleErrors.length).toBeLessThanOrEqual(1);
    for (const error of consoleErrors) {
      expect(error.message).toMatch(
        /^Failed to load resource: the server responded with a status of 429/
      );
      if (error.url)
        expect(new URL(error.url).pathname).toBe('/api/onboarding/intake');
    }
    await testInfo.attach('expected-rate-limit-evidence', {
      body: JSON.stringify({
        httpErrors,
        consoleErrors,
        pageErrors,
        submissionCount: submissions.length,
      }),
      contentType: 'application/json',
    });
  });
}
