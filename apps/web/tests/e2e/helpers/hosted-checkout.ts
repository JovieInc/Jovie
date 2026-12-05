import { expect, type Frame, type Locator, type Page } from '@playwright/test';
import {
  hostedStripeFrames,
  readHostedCheckoutFormProgress,
} from './hosted-checkout-form';

type RequiredCardField = {
  readonly name: 'card number' | 'expiry' | 'security code';
  readonly autocomplete: 'cc-number' | 'cc-exp' | 'cc-csc';
};

const CARD_FIELD_UNAVAILABLE = 'Ordinary Stripe TEST card field unavailable';
const CARD_CHOICE = { name: /^(card|pay with card)$/i };

export function isDetachedFrame(frame: Frame, error: unknown) {
  // An iframe replacement can be detected before its detach event arrives.
  return (
    frame.isDetached() ||
    (error instanceof Error &&
      /^(?:locator\.\w+: )?Frame was detached\b/i.test(error.message))
  );
}

async function findUniqueStripeControl(
  page: Page,
  locate: (frame: Frame) => Locator
) {
  let candidate: { frame: Frame; control: Locator } | undefined;
  for (const frame of hostedStripeFrames(page)) {
    const control = locate(frame).filter({ visible: true });
    try {
      const count = await control.count();
      if (count === 0) continue;
      if (candidate || count !== 1 || !(await control.isEnabled())) return;
      candidate = { frame, control };
    } catch (error) {
      if (!isDetachedFrame(frame, error)) throw error;
    }
  }
  return candidate;
}

async function openOrdinaryCardForm(page: Page): Promise<boolean> {
  const candidate = await findUniqueStripeControl(page, frame => {
    const radio = frame.getByRole('radio', { ...CARD_CHOICE, checked: false });
    const namedCard = frame
      .getByRole('button', { name: /^card$/i })
      .and(
        frame.locator(':not([aria-expanded="true"]):not([aria-pressed="true"])')
      );
    // A pay-labelled button is only a choice when it is a closed disclosure.
    const disclosure = frame
      .getByRole('button', CARD_CHOICE)
      .and(frame.locator('[aria-expanded="false"]'));
    return radio.or(namedCard).or(disclosure);
  });
  if (!candidate) return false;

  try {
    await candidate.control.click({ timeout: 2_000 });
  } catch (error) {
    if (!isDetachedFrame(candidate.frame, error)) throw error;
    // A rerender can detach the frame after the click. Poll for fields after
    // an attempted selection so a second click cannot close the new form.
  }
  return true;
}

function autocompleteSelector(field: RequiredCardField) {
  return `input[autocomplete~="${field.autocomplete}"]`;
}

async function fillCheckoutInput(
  input: Locator,
  value: string,
  options?: { field?: RequiredCardField; timeout: number }
) {
  if (!options) {
    await input.fill(value);
    return;
  }
  const { field, timeout } = options;
  await input.fill(value, { timeout });
  if (!field) return;

  const digits = value.replace(/\D/g, '');
  const readDigits = async () =>
    (await input.inputValue({ timeout })).replace(/\D/g, '');
  if ((await readDigits()) === digits) return;

  // An input mask can discard part of a bulk fill. Retry entry through
  // ordinary key events on this field before any Checkout submission.
  await input.press('ControlOrMeta+a', { timeout });
  await input.pressSequentially(value, { timeout });
  if ((await readDigits()) !== digits) {
    throw new Error(
      `Stripe TEST ${field.name} did not retain its entered digits`
    );
  }
}

export async function fillUniqueStripeInput(
  page: Page,
  selector: string,
  value: string,
  field?: RequiredCardField,
  options?: { readonly onlyWhenEmpty?: boolean }
) {
  const input = await findUniqueStripeControl(page, frame =>
    frame.locator(selector)
  );
  if (!input) return false;
  try {
    if (options?.onlyWhenEmpty) {
      const current = (
        await input.control.inputValue({ timeout: 2_000 })
      ).trim();
      if (current) return true;
    }
    await fillCheckoutInput(input.control, value, { field, timeout: 2_000 });
    return true;
  } catch (error) {
    if (isDetachedFrame(input.frame, error)) return false;
    throw error;
  }
}

async function observeCardForm(
  page: Page,
  selector: string,
  field: RequiredCardField
) {
  // Retain only signals about the ordinary form on Stripe-controlled frames.
  // Frame URLs, field values and provider text never enter the receipt.
  const stripeFrames = hostedStripeFrames(page);
  const fields = await Promise.allSettled(
    stripeFrames.map(async frame => {
      const controls = [
        frame.locator(selector),
        frame.locator(autocompleteSelector(field)),
        frame
          .getByRole('radio', CARD_CHOICE)
          .or(frame.getByRole('button', CARD_CHOICE)),
        frame.getByRole('button', {
          name: /^(pay without link|pay as guest)$/i,
        }),
      ];
      return Promise.all(
        controls.map(control => control.filter({ visible: true }).count())
      );
    })
  );
  const observed = fields.flatMap(result =>
    result.status === 'fulfilled' ? [result.value] : []
  );
  const [named, standard, choice, guest] = [0, 1, 2, 3].map(index =>
    observed.reduce((total, signals) => total + signals[index], 0)
  );
  return `frames=${observed.length}/${stripeFrames.length}, name=${named}, autocomplete=${standard}, card choice=${choice}, guest choice=${guest}`;
}

export async function fillVisibleStripeInput(
  frame: Frame,
  selector: string,
  value: string,
  field?: RequiredCardField,
  options?: { readonly onlyWhenEmpty?: boolean }
): Promise<boolean> {
  const input = frame.locator(selector).filter({ visible: true }).first();
  try {
    if (!(await input.isVisible())) return false;
    if (options?.onlyWhenEmpty) {
      const current = (await input.inputValue({ timeout: 2_000 })).trim();
      if (current) return true;
    }
    await fillCheckoutInput(
      input,
      value,
      field ? { field, timeout: 2_000 } : undefined
    );
    return true;
  } catch (error) {
    if (isDetachedFrame(frame, error)) return false;
    throw error;
  }
}

/** Fill the ordinary Stripe form only. Challenges/timeouts remain visible failures. */
export async function fillStripeInput(
  page: Page,
  selector: string,
  value: string,
  field?: RequiredCardField
) {
  let attemptedCardSelection = false;
  try {
    await expect
      .poll(
        async () => {
          for (const frame of field
            ? hostedStripeFrames(page)
            : page.frames()) {
            if (await fillVisibleStripeInput(frame, selector, value, field))
              return true;
          }
          if (
            field &&
            (await fillUniqueStripeInput(
              page,
              autocompleteSelector(field),
              value,
              field
            ))
          )
            return true;
          if (field?.name === 'card number' && !attemptedCardSelection) {
            attemptedCardSelection = await openOrdinaryCardForm(page);
          }
          return false;
        },
        { timeout: 15_000, message: CARD_FIELD_UNAVAILABLE }
      )
      .toBe(true);
  } catch (error) {
    if (
      !field ||
      !(error instanceof Error) ||
      !error.message.startsWith(CARD_FIELD_UNAVAILABLE)
    )
      throw error;
    const observation = await observeCardForm(page, selector, field);
    throw new Error(`Stripe TEST ${field.name} unavailable (${observation})`, {
      cause: error,
    });
  }
}

export {
  completeCardPayment,
  submitCardPayment,
} from './hosted-checkout-payment';

export async function expectHostedCardDecline(
  page: Page,
  readProviderDecline?: () => Promise<boolean>
) {
  try {
    await expect
      .poll(
        async () => {
          const matches = await Promise.all(
            hostedStripeFrames(page).map(async frame => {
              try {
                return await frame
                  .getByText(
                    /\b(?:card|payment) (?:was |has been )?declined\b/i
                  )
                  .filter({ visible: true })
                  .count();
              } catch (error) {
                if (!isDetachedFrame(frame, error)) throw error;
                return 0;
              }
            })
          );
          return matches.some(count => count > 0);
        },
        { timeout: 30_000 }
      )
      .toBe(true);
  } catch (error) {
    const frames = hostedStripeFrames(page);
    const [alerts, providerDeclined] = await Promise.all([
      Promise.allSettled(
        frames.map(async frame => {
          const visible = frame.getByRole('alert').filter({ visible: true });
          const [count, retry] = await Promise.all([
            visible.count(),
            visible
              .filter({
                hasText:
                  /\b(?:try|use) (?:a )?(?:different|another) (?:card|payment method)\b/i,
              })
              .count(),
          ]);
          return { count, retry };
        })
      ),
      readProviderDecline?.().catch(() => null) ?? null,
    ]);
    const messages = alerts.flatMap(result =>
      result.status === 'fulfilled' ? [result.value] : []
    );
    const visibleAlerts = messages.reduce(
      (total, message) => total + message.count,
      0
    );
    const retryAlerts = messages.reduce(
      (total, message) => total + message.retry,
      0
    );
    // An alert advising another payment method is truthful decline feedback
    // only when Stripe also records that this TEST payment was declined.
    if (retryAlerts > 0 && providerDeclined === true) return;
    const form = await readHostedCheckoutFormProgress(page);
    throw new Error(
      `Stripe TEST decline message unavailable (frames=${frames.length}, alerts=${visibleAlerts}, retry alerts=${retryAlerts}, provider decline=${providerDeclined ?? 'unavailable'}, invalid controls=${JSON.stringify(form.invalidControls)})`,
      { cause: error }
    );
  }
}
