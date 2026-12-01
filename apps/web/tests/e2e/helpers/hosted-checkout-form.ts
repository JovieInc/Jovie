import type { Frame, Page } from '@playwright/test';

export const NAMED_CARD_NUMBER =
  'input[name="cardnumber"], input[name="cardNumber"]';
export const NAMED_CARD_EXPIRY =
  'input[name="exp-date"], input[name="cardExpiry"]';
export const NAMED_CARD_CVC = 'input[name="cvc"], input[name="cardCvc"]';
export const CARD_NUMBER_INPUT = `${NAMED_CARD_NUMBER}, input[autocomplete~="cc-number"]`;

const INVALID_CONTROL =
  'input:invalid, select:invalid, textarea:invalid, [aria-invalid="true"]';
const CHECKOUT_FIELD_SELECTORS = {
  cardNumber: CARD_NUMBER_INPUT,
  expiry: `${NAMED_CARD_EXPIRY}, input[autocomplete~="cc-exp"]`,
  securityCode: `${NAMED_CARD_CVC}, input[autocomplete~="cc-csc"]`,
  billingName:
    'input[name="billingName"], input[name="name"], input[autocomplete~="cc-name"], input[autocomplete~="name"], input[autocomplete~="billing"][autocomplete~="name"]',
  postalCode:
    'input[name="postal"], input[name="billingPostalCode"], input[autocomplete~="postal-code"]',
  phone:
    'input[type="tel"], input[name="phone"], input[name="billingPhone"], input[autocomplete~="tel"]',
  country:
    '[name="billingCountry"], [autocomplete~="country"], [autocomplete~="country-name"]',
  address:
    '[autocomplete~="street-address"], [autocomplete~="address-line1"], [autocomplete~="address-line2"], [autocomplete~="address-level1"], [autocomplete~="address-level2"]',
  email: 'input[type="email"], input[autocomplete~="email"]',
};

export function hostedStripeFrames(page: Page) {
  const checkout = URL.parse(page.url());
  if (checkout?.origin !== 'https://checkout.stripe.com') return [];
  return page.frames().filter(frame => {
    const url = URL.parse(frame.url());
    return url?.protocol === 'https:' && url.hostname.endsWith('.stripe.com');
  });
}

async function observeInvalidControls(frame: Frame) {
  return frame
    .locator(INVALID_CONTROL)
    .filter({ visible: true })
    .evaluateAll((controls, fields) => {
      // Only fixed labels and browser validity flags leave the hosted page.
      const labelFields = [
        ['cardNumber', /\bcard number\b/i],
        ['expiry', /\b(?:expir(?:y|ation)(?: date)?|mm\s*[/–-]\s*yy)\b/i],
        ['securityCode', /\b(?:cvc|cvv|security code)\b/i],
        [
          'billingName',
          /^(?:full )?name$|\b(?:billing name|cardholder(?: name)?|name on (?:the )?card|full name)\b/i,
        ],
        ['postalCode', /\b(?:zip(?: code)?|post(?:al code|code))\b/i],
        ['phone', /\b(?:phone(?: number)?|mobile(?: (?:number|phone))?)\b/i],
        ['country', /\b(?:country|country or region)\b/i],
        ['address', /\b(?:street address|address line [12]|city|province)\b/i],
        ['email', /\bemail(?: address)?\b/i],
      ] as const;
      return controls.map(control => {
        const native =
          control instanceof HTMLInputElement ||
          control instanceof HTMLSelectElement ||
          control instanceof HTMLTextAreaElement
            ? control
            : null;
        const validity = native?.validity;
        const direct = fields.find(([, selector]) => control.matches(selector));
        const related = new Set<string>();
        if (!direct) {
          // Stripe can put aria-invalid on a group or associate a custom
          // field with a label. Ambiguous groups stay unclassified.
          for (const [field, selector] of fields) {
            if (control.querySelector(selector)) related.add(field);
          }
          const labelIds = (control.getAttribute('aria-labelledby') ?? '')
            .split(/\s+/)
            .filter(Boolean)
            .slice(0, 8);
          const labels = [
            control.getAttribute('aria-label'),
            ...Array.from(native?.labels ?? [], label => label.textContent),
            ...labelIds.map(
              id => control.ownerDocument.getElementById(id)?.textContent
            ),
          ];
          for (const [field, pattern] of labelFields) {
            if (labels.some(label => label && pattern.test(label.trim()))) {
              related.add(field);
            }
          }
        }
        const field =
          direct?.[0] ??
          (related.size === 1 ? [...related][0] : 'unclassified');
        const kind =
          native?.localName ??
          (control.childElementCount || control.getAttribute('role') === 'group'
            ? 'group'
            : 'other');
        const unknownInput =
          field === 'unclassified' && native instanceof HTMLInputElement
            ? native
            : null;
        return {
          field,
          kind,
          reason: validity?.valueMissing
            ? 'required'
            : validity?.tooShort
              ? 'tooShort'
              : validity && !validity.valid
                ? 'nativeInvalid'
                : 'ariaInvalid',
          ...(unknownInput && {
            // DOM normalizes input.type. Never record a name or value.
            inputType: unknownInput.type,
            autocomplete: unknownInput.autocomplete || undefined,
            required:
              unknownInput.required ||
              unknownInput.getAttribute('aria-required') === 'true',
            hasEntry: ['checkbox', 'radio'].includes(unknownInput.type)
              ? unknownInput.checked
              : unknownInput.value.length > 0,
          }),
        };
      });
    }, Object.entries(CHECKOUT_FIELD_SELECTORS));
}

/** Record only bounded validation categories while the hosted form is visible. */
export async function readHostedCheckoutFormProgress(page: Page) {
  const frames = hostedStripeFrames(page);
  const states = await Promise.allSettled(
    frames.map(async frame => {
      const [alerts, invalidControls] = await Promise.all([
        frame.getByRole('alert').filter({ visible: true }).count(),
        observeInvalidControls(frame),
      ]);
      return { alerts, invalidControls };
    })
  );
  const observed = states.flatMap(state =>
    state.status === 'fulfilled' ? [state.value] : []
  );
  const invalidControls = observed.flatMap(state => state.invalidControls);
  return {
    frames: frames.length,
    observedFrames: observed.length,
    alerts: observed.reduce((total, state) => total + state.alerts, 0),
    invalidFields: invalidControls.length,
    invalidControls: invalidControls.slice(0, 8),
  };
}
