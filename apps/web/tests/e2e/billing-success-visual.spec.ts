import { expect, test } from '@playwright/test';

// UI-only fixture: payment correctness stays in claim-checkout.spec.ts.
// Hold the existing checkout read until pending geometry has been measured.
test.use({ storageState: { cookies: [], origins: [] } });

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  test(`billing confirmation stays anchored at ${viewport.width}px`, async ({
    page,
  }) => {
    await page.setViewportSize(viewport);
    const auth = await page.request.get(
      '/api/dev/test-auth/enter?persona=creator&redirect=/billing/success',
      { maxRedirects: 0 }
    );
    expect(auth.status()).toBe(303);
    await page.route('**/api/billing/status', route =>
      route.fulfill({ json: { isPro: false, plan: 'free' } })
    );
    let releaseCheckout!: () => void;
    const checkoutReady = new Promise<void>(resolve => {
      releaseCheckout = resolve;
    });
    await page.route('**/api/billing/checkout-session**', async route => {
      await checkoutReady;
      await route.fulfill({
        json: {
          status: 'confirmed',
          paymentStatus: 'paid',
          plan: 'pro',
          needsProfile: false,
          proofPending: false,
          profileShareUrl: null,
        },
      });
    });

    try {
      await page.goto('/billing/success?session_id=cs_test_layout', {
        waitUntil: 'domcontentloaded',
      });
      const pending = page.getByTestId('checkout-success-pending');
      await expect(pending).toBeVisible();
      await page.evaluate(() => document.fonts.ready);
      const before = await pending.boundingBox();
      expect(before).not.toBeNull();
      await test.info().attach('billing-pending', {
        body: await page.screenshot({
          path: test.info().outputPath('billing-pending.png'),
        }),
        contentType: 'image/png',
      });

      releaseCheckout();
      const paid = page.getByTestId('checkout-success-paid');
      await expect(paid).toBeVisible();
      await expect(page.getByTestId('checkout-success-status')).toBeVisible();
      const after = await paid.boundingBox();
      expect(after).not.toBeNull();
      expect(after!.y).toBeCloseTo(before!.y, 0);
      expect(after!.x).toBeCloseTo(before!.x, 0);
      expect(after!.width).toBeCloseTo(before!.width, 0);
      expect(after!.height).toBeGreaterThan(before!.height);
      const fitsViewport = await page.evaluate(
        () => document.documentElement.scrollWidth <= window.innerWidth
      );
      expect(fitsViewport).toBe(true);
      await test.info().attach('billing-paid', {
        body: await page.screenshot({
          path: test.info().outputPath('billing-paid.png'),
        }),
        contentType: 'image/png',
      });
      const footerLink = paid.getByRole('link').last();
      await footerLink.scrollIntoViewIfNeeded();
      await expect(footerLink).toBeInViewport();
      await test.info().attach('billing-paid-footer', {
        body: await page.screenshot({
          path: test.info().outputPath('billing-paid-footer.png'),
        }),
        contentType: 'image/png',
      });
    } finally {
      releaseCheckout();
    }
  });
}

const resumeUrl = 'https://checkout.stripe.com/c/pay/cs_test_recovery';
const recoveryCases = [
  { name: 'no-session', sessionId: '', primary: 'View Billing' },
  {
    name: 'resumable',
    sessionId: 'cs_test_resumable',
    primary: 'Complete checkout',
    checkoutUrl: resumeUrl,
  },
  {
    name: 'unresolved',
    sessionId: 'cs_test_unresolved',
    primary: 'Check Again',
  },
] as const;

for (const viewport of [
  { width: 1440, height: 900 },
  { width: 390, height: 844 },
]) {
  for (const theme of ['light', 'dark'] as const) {
    for (const scenario of recoveryCases) {
      test(`billing recovery ${scenario.name} at ${viewport.width}px in ${theme}`, async ({
        page,
      }) => {
        await page.setViewportSize(viewport);
        await page.emulateMedia({
          colorScheme: theme,
          reducedMotion: 'reduce',
        });
        await page.addInitScript(value => {
          localStorage.setItem('jovie-theme', value);
        }, theme);
        const auth = await page.request.get(
          '/api/dev/test-auth/enter?persona=creator&redirect=/billing/success',
          { maxRedirects: 0 }
        );
        expect(auth.status()).toBe(303);

        await page.route('**/api/billing/status', route =>
          route.fulfill({ json: { isPro: false, plan: 'free' } })
        );
        const checkoutUrl =
          'checkoutUrl' in scenario ? scenario.checkoutUrl : null;
        let reads = 0;
        await page.route('**/api/billing/checkout-session**', route => {
          expect(route.request().method()).toBe('GET');
          reads += 1;
          return route.fulfill({
            json: {
              status: 'unconfirmed',
              sessionStatus: checkoutUrl ? 'open' : 'complete',
              plan: null,
              checkoutUrl,
            },
          });
        });

        const query = scenario.sessionId
          ? `?session_id=${scenario.sessionId}`
          : '';
        await page.goto(`/billing/success${query}`);
        const recovery = page.getByTestId('checkout-success-recovery');
        await expect(recovery).toBeVisible();
        const root = page.locator('html');
        if (theme === 'dark') {
          await expect(root).toHaveClass(/\bdark\b/);
        } else {
          await expect(root).not.toHaveClass(/\bdark\b/);
        }
        await expect(page.getByTestId('checkout-success-paid')).toHaveCount(0);

        const actions = recovery.locator('a, button');
        const primary = recovery.locator('[data-variant="primary"]');
        await expect(primary).toHaveCount(1);
        await expect(primary).toHaveAccessibleName(scenario.primary);
        await expect(actions.first()).toHaveAccessibleName(scenario.primary);
        await expect(actions.last()).toHaveAccessibleName('Go home');
        await expect(
          recovery.getByRole('link', { name: 'View Billing' })
        ).toHaveCount(1);
        await expect(
          recovery.getByRole('link', { name: 'Contact support' })
        ).toBeVisible();

        const resume = recovery.getByRole('link', {
          name: 'Complete checkout',
        });
        if (checkoutUrl) {
          await expect(resume).toHaveAttribute('href', checkoutUrl);
        } else {
          await expect(resume).toHaveCount(0);
        }

        const boxes = await actions.evaluateAll(elements =>
          elements.map(element => {
            const face = element.getBoundingClientRect();
            const target = getComputedStyle(element, '::before');
            const width = Math.max(
              face.width,
              Number.parseFloat(target.minWidth)
            );
            const height = Math.max(
              face.height,
              Number.parseFloat(target.minHeight)
            );
            const x = face.left + face.width / 2;
            const y = face.top + face.height / 2;
            const top = y - height / 2;
            const bottom = y + height / 2;
            return {
              top,
              right: x + width / 2,
              bottom,
              left: x - width / 2,
              width,
              height,
              hitsExpandedArea:
                element.contains(document.elementFromPoint(x, top + 1)) &&
                element.contains(document.elementFromPoint(x, bottom - 1)),
            };
          })
        );
        for (const [index, box] of boxes.entries()) {
          expect(box.hitsExpandedArea).toBe(true);
          expect(box.height).toBeGreaterThanOrEqual(44);
          expect(box.width).toBeGreaterThanOrEqual(44);
          expect(box.left).toBeGreaterThanOrEqual(0);
          expect(box.right).toBeLessThanOrEqual(viewport.width);
          for (const other of boxes.slice(index + 1)) {
            expect(
              box.right <= other.left ||
                other.right <= box.left ||
                box.bottom <= other.top ||
                other.bottom <= box.top
            ).toBe(true);
          }
        }
        expect(
          await page.evaluate(
            () =>
              document.documentElement.scrollWidth <= window.innerWidth &&
              document.documentElement.scrollHeight <= window.innerHeight
          )
        ).toBe(true);

        await page.evaluate(() => document.fonts.ready);
        await test
          .info()
          .attach(
            `billing-recovery-${scenario.name}-${viewport.width}-${theme}`,
            {
              body: await page.screenshot({
                fullPage: true,
                path: test.info().outputPath('billing-recovery.png'),
              }),
              contentType: 'image/png',
            }
          );

        await primary.focus();
        for (const action of (await actions.all()).slice(1)) {
          await page.keyboard.press('Tab');
          await expect(action).toBeFocused();
        }

        const recheck = recovery.getByRole('button', { name: 'Check Again' });
        if (scenario.sessionId) {
          await expect(recheck).toHaveAttribute('type', 'button');
          const readsBeforeRecheck = reads;
          expect(readsBeforeRecheck).toBeGreaterThan(0);
          await recheck.press('Enter');
          await expect.poll(() => reads).toBe(readsBeforeRecheck + 1);
          await expect(recovery).toBeVisible();
          await expect(page.getByTestId('checkout-success-paid')).toHaveCount(
            0
          );
        } else {
          await expect(recheck).toHaveCount(0);
          expect(reads).toBe(0);
        }
      });
    }
  }
}
