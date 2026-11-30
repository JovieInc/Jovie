import { expect, type Frame, type Page } from '@playwright/test';
import type { CardDetails } from './stripe-helpers';

async function fillVisibleStripeInput(
  frame: Frame,
  selector: string,
  value: string
): Promise<boolean> {
  const input = frame.locator(selector).filter({ visible: true }).first();
  try {
    if (!(await input.isVisible())) return false;
    await input.fill(value);
    return true;
  } catch (error) {
    // Checkout can replace its iframe while Playwright is probing a field.
    // A replacement can be detected before the detach event reaches Frame.
    if (
      frame.isDetached() ||
      (error instanceof Error &&
        /^(?:locator\.\w+: )?Frame was detached\b/i.test(error.message))
    ) {
      return false;
    }
    throw error;
  }
}

/** Fill the ordinary Stripe form only. Challenges/timeouts remain visible failures. */
export async function fillStripeInput(
  page: Page,
  selector: string,
  value: string
) {
  await expect
    .poll(
      async () => {
        for (const frame of page.frames()) {
          if (await fillVisibleStripeInput(frame, selector, value)) return true;
        }
        return false;
      },
      {
        timeout: 15_000,
        message:
          'Ordinary Stripe TEST card field unavailable; no provider challenge bypass is permitted',
      }
    )
    .toBe(true);
}

export async function submitCardPayment(page: Page, card: CardDetails) {
  const url = new URL(page.url());
  if (url.protocol !== 'https:' || url.hostname !== 'checkout.stripe.com') {
    throw new Error(
      'Card fixtures may only be entered on the Stripe hosted Checkout origin'
    );
  }
  await fillStripeInput(
    page,
    'input[name="cardnumber"], input[name="cardNumber"]',
    card.number
  );
  await fillStripeInput(
    page,
    'input[name="exp-date"], input[name="cardExpiry"]',
    card.exp
  );
  await fillStripeInput(
    page,
    'input[name="cvc"], input[name="cardCvc"]',
    card.cvc
  );
  const name = page
    .locator('input[name="billingName"]')
    .filter({ visible: true })
    .first();
  if (await name.isVisible()) await name.fill('Jovie Sandbox Certification');
  for (const frame of page.frames()) {
    await fillVisibleStripeInput(
      frame,
      'input[name="postal"], input[name="billingPostalCode"]',
      card.postal
    );
  }
  const payButton = page
    .getByRole('button', {
      name: /pay|subscribe|complete order|start trial|place order/i,
    })
    .first();
  await expect(payButton).toBeEnabled({ timeout: 10_000 });
  await payButton.click();
}

/**
 * Exercise the supported customer form with a documented TEST card. Stripe
 * frontend security can block automation (docs.stripe.com/automated-testing);
 * this helper never solves/bypasses a challenge or substitutes an API payment.
 */
export async function completeCardPayment(page: Page, card: CardDetails) {
  await Promise.all([
    page.waitForURL(url => url.hostname !== 'checkout.stripe.com', {
      timeout: 60_000,
    }),
    submitCardPayment(page, card),
  ]);
}
