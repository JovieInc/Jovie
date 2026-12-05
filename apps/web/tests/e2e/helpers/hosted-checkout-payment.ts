import { expect, type Frame, type Locator, type Page } from '@playwright/test';
import {
  fillStripeInput,
  fillUniqueStripeInput,
  fillVisibleStripeInput,
  isDetachedFrame,
} from './hosted-checkout';
import {
  CARD_NUMBER_INPUT,
  hostedStripeFrames,
  NAMED_CARD_CVC,
  NAMED_CARD_EXPIRY,
  NAMED_CARD_NUMBER,
} from './hosted-checkout-form';
import type { CardDetails } from './stripe-helpers';

const NATIVE_SUBMIT = 'button[type="submit"], input[type="submit"]';
const BILLING_NAME_INPUT =
  'input[name="billingName"], input[name="name"], input[autocomplete~="cc-name"], input[autocomplete~="name"], input[autocomplete~="billing"][autocomplete~="name"]';
const PHONE_INPUT =
  'input[type="tel"], input[name="phone"], input[name="billingPhone"], input[autocomplete~="tel"]';
/** Stripe-documented US TEST phone shape; never a real contact. */
const TEST_CHECKOUT_PHONE = '4155550132';

async function observeNativeCardSubmits(page: Page) {
  const observed = await Promise.all(
    hostedStripeFrames(page).map(async frame => {
      const visibleCardNumber = frame
        .locator(CARD_NUMBER_INPUT)
        .and(frame.locator(':not([form])'))
        .filter({ visible: true });
      // A native submit in the card form can have a different label from the
      // main Checkout button. Require the card field and use the form owner
      // so a similarly labelled wallet or disclosure cannot qualify.
      const control = frame
        .locator('form')
        .filter({ has: visibleCardNumber })
        .locator(`:is(${NATIVE_SUBMIT}):not([form])`)
        .filter({ visible: true });
      try {
        return { frame, control, count: await control.count() };
      } catch (error) {
        if (!isDetachedFrame(frame, error)) throw error;
        return undefined;
      }
    })
  );
  const frames = observed.filter(result => result !== undefined);
  return {
    cardCount: frames.reduce((sum, frame) => sum + frame.count, 0),
    single: frames.find(frame => frame.count === 1),
  };
}

async function submitOrdinaryCheckoutForm(
  page: Page,
  billingNameFilled: boolean,
  postalCodeFilled: boolean
) {
  const buttons = page
    .getByRole('button', {
      name: /^(?:pay(?!\s+(?:with|without|using|via)\b)|subscribe|complete order|start trial|place order)\b/i,
    })
    .and(page.locator(':not([aria-expanded]):not([aria-pressed])'))
    .filter({ visible: true });
  const namedNative = buttons.and(page.locator(NATIVE_SUBMIT));
  let submit: { frame: Frame; control: Locator } | undefined;
  let cardCount = 0;
  try {
    await expect
      .poll(
        async () => {
          if (URL.parse(page.url())?.origin !== 'https://checkout.stripe.com') {
            throw new Error('Stripe TEST Checkout left its hosted origin');
          }
          const observed = await observeNativeCardSubmits(page);
          cardCount = observed.cardCount;
          if (cardCount > 1) return false;

          const frame = observed.single?.frame ?? page.mainFrame();
          const control =
            observed.single?.control ??
            ((await namedNative.count()) > 0 ? namedNative : buttons);
          try {
            if ((await control.count()) !== 1 || !(await control.isEnabled())) {
              return false;
            }
            submit = { frame, control };
            return true;
          } catch (error) {
            if (!isDetachedFrame(frame, error)) throw error;
            return false;
          }
        },
        { timeout: 10_000 }
      )
      .toBe(true);
  } catch (error) {
    const [visible, native, invalid] = await Promise.all([
      buttons.count().catch(() => null),
      Promise.all(
        hostedStripeFrames(page).map(frame =>
          frame.locator(NATIVE_SUBMIT).filter({ visible: true }).count()
        )
      )
        .then(counts => counts.reduce((sum, count) => sum + count, 0))
        .catch(() => null),
      page
        .locator(
          'input:invalid, select:invalid, input[aria-invalid="true"], select[aria-invalid="true"]'
        )
        .filter({ visible: true })
        .count()
        .catch(() => null),
    ]);
    throw new Error(
      `Stripe TEST submit unavailable (buttons=${visible}, native=${native}, card form=${cardCount}, invalid=${invalid}, name filled=${billingNameFilled}, postal filled=${postalCodeFilled})`,
      { cause: error }
    );
  }
  if (!submit || !hostedStripeFrames(page).includes(submit.frame)) {
    throw new Error(
      'Stripe TEST Checkout left its hosted origin before submission'
    );
  }
  await submit.control.click();
}

async function fillOptionalCheckoutField(
  page: Page,
  selector: string,
  value: string,
  options?: { readonly onlyWhenEmpty?: boolean }
) {
  for (const frame of hostedStripeFrames(page)) {
    if (
      await fillVisibleStripeInput(frame, selector, value, undefined, options)
    )
      return true;
  }
  return fillUniqueStripeInput(page, selector, value, undefined, options);
}

async function fillRequiredCheckoutCheckboxes(page: Page) {
  let checked = 0;
  for (const frame of hostedStripeFrames(page)) {
    const boxes = frame
      .locator(
        'input[type="checkbox"][required], input[type="checkbox"][aria-required="true"], input[type="checkbox"][aria-invalid="true"]'
      )
      .filter({ visible: true });
    try {
      const count = await boxes.count();
      for (let index = 0; index < count; index += 1) {
        const box = boxes.nth(index);
        if (await box.isChecked()) continue;
        await box.check({ timeout: 2_000 });
        checked += 1;
      }
    } catch (error) {
      if (!isDetachedFrame(frame, error)) throw error;
    }
  }
  return checked;
}

export async function submitCardPayment(page: Page, card: CardDetails) {
  const url = new URL(page.url());
  if (url.protocol !== 'https:' || url.hostname !== 'checkout.stripe.com') {
    throw new Error(
      'Card fixtures may only be entered on the Stripe hosted Checkout origin'
    );
  }
  await fillStripeInput(page, NAMED_CARD_NUMBER, card.number, {
    name: 'card number',
    autocomplete: 'cc-number',
  });
  await fillStripeInput(page, NAMED_CARD_EXPIRY, card.exp, {
    name: 'expiry',
    autocomplete: 'cc-exp',
  });
  await fillStripeInput(page, NAMED_CARD_CVC, card.cvc, {
    name: 'security code',
    autocomplete: 'cc-csc',
  });
  // Hosted Checkout can require email/phone/name beyond the card group. Keep
  // any customer-prefilled values; only enter empty ordinary fields once.
  await fillOptionalCheckoutField(
    page,
    'input[type="email"], input[autocomplete~="email"]',
    'sandbox-checkout@example.com',
    { onlyWhenEmpty: true }
  );
  const billingName = 'Jovie Sandbox Certification';
  const billingNameFilled = await fillOptionalCheckoutField(
    page,
    BILLING_NAME_INPUT,
    billingName,
    { onlyWhenEmpty: true }
  );
  const postalCodeFilled = await fillOptionalCheckoutField(
    page,
    'input[name="postal"], input[name="billingPostalCode"], input[autocomplete~="postal-code"]',
    card.postal,
    { onlyWhenEmpty: true }
  );
  await fillOptionalCheckoutField(page, PHONE_INPUT, TEST_CHECKOUT_PHONE, {
    onlyWhenEmpty: true,
  });
  await fillRequiredCheckoutCheckboxes(page);
  await submitOrdinaryCheckoutForm(page, billingNameFilled, postalCodeFilled);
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
