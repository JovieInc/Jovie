import { expect, test } from '@playwright/test';

test('one mobile tab sends only ordered screen beacons across the signup fixtures', async ({
  page,
}) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.emulateMedia({ colorScheme: 'dark' });
  const events: Record<string, unknown>[] = [];
  await page.route('**/api/journey/step', async route => {
    const body = route.request().postDataJSON();
    if (body.funnel === 'artist_signup') events.push(body);
    await route.fulfill({ status: 204 });
  });
  const visit = async (step: string, expected: string) => {
    await page.goto(
      `/iframe.html?id=features-onboarding-onboarding${step}step--default&viewMode=story`
    );
    await expect.poll(() => events.at(-1)?.step).toBe(expected);
  };
  await visit('who', 'onboarding_started');
  const name = 'Juniper Moonrise';
  await page.getByRole('combobox').fill(name);
  await visit('music', 'catalog_preview');
  await page.getByTestId('onboarding-music-confirm').click();
  await visit('address', 'address_shown');
  await page.getByTestId('onboarding-confirm-handle').click();
  await visit('save', 'save_shown');
  await page.reload();
  await expect(
    page.getByRole('heading', { name: 'Save your page' })
  ).toBeVisible();
  await visit('live', 'page_shown');
  expect(events.map(event => event.step)).toEqual([
    'onboarding_started',
    'catalog_preview',
    'address_shown',
    'save_shown',
    'page_shown',
  ]);
  for (const { stepMs, entryMs, ...event } of events) {
    expect(event).toEqual({
      funnel: 'artist_signup',
      step: expect.any(String),
      surface: event.step === 'page_shown' ? 'dashboard' : 'onboarding',
    });
  }
  expect(JSON.stringify(events)).not.toContain(name);
});

// Component interaction proof, without auth, DB, music enrichment, or model calls.
// The unchanged real-auth Golden Path remains JOV-7192's acceptance gate.
const cases = [
  {
    name: 'desktop',
    width: 1280,
    theme: 'dark',
    reducedMotion: 'no-preference',
  },
  { name: 'tablet', width: 1024, theme: 'dark', reducedMotion: 'reduce' },
  { name: 'mobile', width: 390, theme: 'dark', reducedMotion: 'reduce' },
  {
    name: 'desktop light',
    width: 1280,
    theme: 'light',
    reducedMotion: 'reduce',
  },
] as const;

for (const scenario of cases) {
  test(`onboarding overflow preserves draft and keyboard focus: ${scenario.name}`, async ({
    page,
  }, testInfo) => {
    await page.setViewportSize({ width: scenario.width, height: 720 });
    await page.emulateMedia({ reducedMotion: scenario.reducedMotion });
    await page.goto(
      '/iframe.html?id=features-onboarding-onboardingshell--overflow-actions&viewMode=story'
    );
    await page.evaluate(theme => {
      document.documentElement.classList.toggle('dark', theme === 'dark');
    }, scenario.theme);
    const trigger = page.getByRole('button', { name: 'Onboarding options' });
    const input = page.getByRole('textbox', { name: 'Chat message' });
    // Let the story's own keyboard play finish before checking the mounted UI.
    await expect(trigger).toBeFocused();
    await input.fill('My unfinished reply');
    const before = await input.boundingBox();
    await trigger.click();
    const menu = page.getByRole('menu');
    await expect(menu).toBeVisible();
    await expect(
      page.getByRole('menuitem', { name: 'Sign in' })
    ).toHaveAttribute('href', '/signin?redirect_url=%2Fstart');
    const box = await menu.boundingBox();
    expect(box).not.toBeNull();
    expect(box!.x).toBeGreaterThanOrEqual(0);
    expect(box!.x + box!.width).toBeLessThanOrEqual(scenario.width);
    expect(await input.boundingBox()).toEqual(before);
    await testInfo.attach(
      `onboarding-options-${scenario.name.replaceAll(' ', '-')}.png`,
      {
        body: await page.screenshot(),
        contentType: 'image/png',
      }
    );
    await page.keyboard.press('Escape');
    await expect(menu).toBeHidden();
    await expect(trigger).toBeFocused();
    await expect(input).toHaveValue('My unfinished reply');
    await page.keyboard.press('Enter');
    await expect(
      page.getByRole('menuitem', { name: 'Start over' })
    ).toBeFocused();
    await page.keyboard.press('ArrowDown');
    await expect(page.getByRole('menuitem', { name: 'Sign in' })).toBeFocused();
    // The open menu may cover the input center on narrow screens.
    // Click its visible left edge to exercise a real outside dismissal.
    await input.click({ position: { x: 4, y: 4 } });
    await expect(menu).toBeHidden();
    await expect(input).toBeFocused();
    await expect(input).toHaveValue('My unfinished reply');
  });

  test(`artist confirmation keeps the address step reachable: ${scenario.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: scenario.width, height: 720 });
    await page.emulateMedia({ reducedMotion: scenario.reducedMotion });
    await page.goto(
      '/iframe.html?id=features-onboarding-chatrecovery--second-turn&viewMode=story'
    );
    // A blank /start opens the Who are you? step (JOV-17962).
    const nameField = page.getByRole('combobox', { name: 'Who are you?' });
    await nameField.waitFor();
    await page.evaluate(theme => {
      document.documentElement.classList.toggle('dark', theme === 'dark');
      document.documentElement.dataset.theme = theme;
    }, scenario.theme);

    await nameField.fill(
      'https://open.spotify.com/artist/1ZlSI1juLMMN1HU8X7RViN'
    );
    await page.getByTestId('onboarding-who-use-link').click();
    await expect(page.getByTestId('submitted-turn-count')).toHaveText('1');
    await page.getByRole('button', { name: 'That’s Me' }).click();
    // The confirm-artist turn ships the proposed handle (JOV-10168), so the
    // address step opens without another request.
    const address = page.getByRole('textbox', { name: 'Your Address' });
    await expect(address).toHaveValue('unmarked');
    // Never the fabricated jov.ie/your-handle identity (JOV-10169).
    await expect(page.locator('body')).not.toContainText('your-handle');
    await address.fill('unmarkedlive');
    const next = page.getByRole('button', { name: 'Continue', exact: true });
    await expect(next).toBeEnabled();
    await next.scrollIntoViewIfNeeded();

    // A synthetic DOM click misses the regression: the preview once
    // intercepted the physical pointer over the primary action.
    const receivesPointer = await next.evaluate(button => {
      const rect = button.getBoundingClientRect();
      return button.contains(
        document.elementFromPoint(
          rect.x + rect.width / 2,
          rect.y + rect.height / 2
        )
      );
    });
    expect(receivesPointer).toBe(true);
    await expect(page.getByTestId('submitted-turn-count')).toHaveText('1');
    const options = page.getByRole('button', { name: 'Onboarding options' });
    await options.click();
    const signIn = page.getByRole('menuitem', { name: 'Sign in', exact: true });
    await expect(signIn).toBeVisible();
    await expect(signIn).toHaveAttribute(
      'href',
      '/signin?redirect_url=%2Fstart'
    );
    await page.keyboard.press('Escape');
    await expect(page.getByRole('menu')).toBeHidden();
    await expect(options).toBeFocused();
    await expect(address).toHaveValue('unmarkedlive');
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    ).toBe(true);
  });
}

for (const scenario of cases) {
  test(`identity conflict preserves controls, intent, and composer: ${scenario.name}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width: scenario.width, height: 720 });
    await page.emulateMedia({ reducedMotion: scenario.reducedMotion });
    await page.goto(
      '/iframe.html?id=features-onboarding-chatrecovery--identity-conflict&viewMode=story'
    );
    const toggle = page.getByRole('button', { name: 'Toggle Conflict' });
    await toggle.waitFor();
    await page.evaluate(theme => {
      document.documentElement.classList.toggle('dark', theme === 'dark');
      document.documentElement.dataset.theme = theme;
    }, scenario.theme);
    const nav = page.getByTestId('onboarding-sign-in-header');
    const slot = page.getByTestId('onboarding-identity-recovery-slot');
    const transcript = page.getByTestId('recovery-transcript');
    const input = page.getByRole('textbox', { name: 'Chat message' });
    await input.fill('Keep this intent');
    const before = {
      nav: await nav.boundingBox(),
      slot: await slot.boundingBox(),
      transcript: await transcript.boundingBox(),
      input: await input.boundingBox(),
    };
    await toggle.click();
    await expect(page.getByRole('alert')).toContainText(
      'verified profile claim flow'
    );
    const disclosure = page.getByRole('button', { name: 'Profile Conflict' });
    await expect(disclosure).toHaveAttribute('aria-expanded', 'false');
    expect(await nav.boundingBox()).toEqual(before.nav);
    expect(await transcript.boundingBox()).toEqual(before.transcript);
    expect(await input.boundingBox()).toEqual(before.input);
    await disclosure.click();
    const recovery = page.getByRole('button', { name: 'Switch Account' });
    await expect(recovery).toBeVisible();
    const after = {
      nav: await nav.boundingBox(),
      slot: await slot.boundingBox(),
      transcript: await transcript.boundingBox(),
      input: await input.boundingBox(),
    };
    expect(after.nav).toEqual(before.nav);
    const panel = await page
      .getByTestId('onboarding-identity-conflict')
      .boundingBox();
    expect(after.transcript!.y - before.transcript!.y).toBeCloseTo(
      panel!.height
    );
    expect(after.input).toEqual(before.input);
    const alert = await page
      .getByTestId('onboarding-identity-conflict')
      .getByText(/This artist/)
      .boundingBox();
    expect(alert!.y).toBeGreaterThanOrEqual(after.nav!.y + after.nav!.height);
    expect(alert!.y + alert!.height).toBeLessThanOrEqual(after.transcript!.y);
    for (const control of [
      page.getByRole('button', { name: 'Log Out' }),
      recovery,
      input,
    ]) {
      expect(
        await control.evaluate(element => {
          const box = element.getBoundingClientRect();
          return element.contains(
            document.elementFromPoint(
              box.x + box.width / 2,
              box.y + box.height / 2
            )
          );
        })
      ).toBe(true);
    }
    await recovery.click();
    await expect(page.getByTestId('recovery-switch-count')).toHaveText('1');
    await recovery.focus();
    await page.keyboard.press('Enter');
    await expect(page.getByTestId('recovery-switch-count')).toHaveText('2');
    await expect(input).toHaveValue('Keep this intent');
    await expect(transcript).toContainText(
      'I want a profile that converts fans'
    );
    await page.screenshot({
      path: `${test.info().outputDir}/identity-conflict.png`,
    });
    await toggle.click();
    await expect(page.getByRole('alert')).toHaveCount(0);
    expect(await transcript.boundingBox()).toEqual(before.transcript);
    expect(await input.boundingBox()).toEqual(before.input);
    expect(
      await page.evaluate(
        () => document.documentElement.scrollWidth <= innerWidth
      )
    ).toBe(true);
  });
}

// Steps 1 to 3 are walked for real in start-onboarding-chat.spec.ts. Step 4
// sits behind sign-up, so its headline is measured against their stories.
for (const { width, height } of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`step 4 keeps the headline where steps 1 to 3 put it at ${width}x${height}`, async ({
    page,
  }) => {
    await page.setViewportSize({ width, height });
    const tops: Record<string, number | undefined> = {};
    for (const step of ['who', 'music', 'address', 'live']) {
      await page.goto(
        `/iframe.html?id=features-onboarding-onboarding${step}step--default&viewMode=story`
      );
      const headline = page.getByTestId('onboarding-step-headline');
      await headline.waitFor();
      await page.evaluate(() => document.fonts.ready);
      tops[step] = (await headline.boundingBox())?.y;
    }
    expect(tops).toEqual({
      who: tops.live,
      music: tops.live,
      address: tops.live,
      live: expect.any(Number),
    });
  });
}
