import { mkdir } from 'node:fs/promises';
import { chromium, type Page } from '@playwright/test';
import { syntheticBrowser } from '../../../../../scripts/lib/synthetic-browser.cjs';

const origin = 'http://127.0.0.1:6017';
const folder = 'test-results/payment-recovery';
const sizes = [
  { width: 390, height: 844 },
  { width: 1440, height: 900 },
];

async function picture(page: Page, name: 'cancel' | 'refund') {
  const text = (await page.locator('body').innerText()).replace(
    /\bsupport@jov\.ie\b/g,
    ''
  );
  if (
    /(?:cus_|sub_|pi_|ch_|re_|sk_|rk_|cs_|price_)[a-z0-9]{6}|@|example\.test/i.test(
      text
    )
  )
    throw new Error('Unsafe picture');
  await page.screenshot({
    path: folder + '/' + name + '-' + page.viewportSize()?.width + '.png',
    animations: 'disabled',
  });
}

export async function screens(
  name: 'cancel' | 'refund',
  data: {
    success: boolean;
    cancelAtPeriodEnd: boolean;
    paid: boolean;
    amount: number;
    currency: string;
    plan: string;
    cancelAt: string;
    refundConfirmed: boolean;
  }
) {
  await mkdir(folder, { recursive: true });
  const browser = await chromium.launch({
    env: { HOME: process.env.HOME ?? '/tmp', PATH: process.env.PATH ?? '' },
  });
  try {
    for (const viewport of sizes) {
      const page = await browser.newPage(
        syntheticBrowser({
          viewport,
          locale: 'en-US',
          timezoneId: 'UTC',
          serviceWorkers: 'block',
        })
      );
      page.setDefaultNavigationTimeout(300000);
      await page.route('**/*', route =>
        new URL(route.request().url()).origin === origin
          ? route.continue()
          : route.abort()
      );
      await page.addInitScript(input => {
        Object.assign(window, {
          __jovieApiMock({ url }: { url: URL }) {
            switch (url.pathname) {
              case '/api/billing/status':
                return Response.json({
                  isPro: input.paid,
                  plan: input.plan,
                  stripeCustomerId: 'cus_fixture',
                  stripeSubscriptionId: input.paid ? 'sub_fixture' : null,
                });
              case '/api/stripe/pricing-options':
                return Response.json({
                  options: [
                    {
                      priceId: 'price_fixture',
                      plan: input.plan,
                      amount: input.amount,
                      currency: input.currency,
                      interval: 'month',
                      description: input.plan,
                    },
                  ],
                });
              case '/api/billing/history':
                return Response.json({ entries: [] });
              case '/api/stripe/cancel':
                return Response.json({
                  success: input.success,
                  cancelAtPeriodEnd: input.cancelAtPeriodEnd,
                  cancelAt: input.cancelAt,
                });
              default:
                return Response.json({});
            }
          },
        });
      }, data);
      if (name === 'cancel') {
        await page.goto(
          origin +
            '/iframe.html?id=organisms-billingdashboard--default&viewMode=story'
        );
        const cancel = { name: 'Cancel Subscription', exact: true };
        await page.getByRole('button', cancel).click({ timeout: 90000 });
        await page
          .locator('[role=alertdialog]')
          .getByRole('button', cancel)
          .click();
        const day = new Date(data.cancelAt).toLocaleDateString('en-US', {
          year: 'numeric',
          month: 'long',
          day: 'numeric',
          timeZone: 'UTC',
        });
        await page
          .getByText(new RegExp(day + '.*cancellation scheduled', 'i'))
          .first()
          .waitFor({ timeout: 10000 });
      } else {
        if (data.paid || !data.refundConfirmed)
          throw new Error('No settled return');
        await page.goto(
          origin +
            '/iframe.html?id=claim-claimstatusscreen--turned-down&viewMode=story&args=proof.refundStatus:succeeded'
        );
        await page
          .getByText(
            /canceled your subscription and refunded your first month/i
          )
          .waitFor({ timeout: 90000 });
      }
      await picture(page, name);
      await page.close();
    }
  } finally {
    await browser.close();
  }
}
