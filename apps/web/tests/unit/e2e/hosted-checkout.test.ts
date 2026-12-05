import type { Frame, Page } from '@playwright/test';
import { describe, expect, it, vi } from 'vitest';
import { fillStripeInput } from '../../e2e/helpers/hosted-checkout';
import { readHostedCheckoutFormProgress } from '../../e2e/helpers/hosted-checkout-form';

const SELECTOR = 'input[name="cardNumber"]';
const CHECKOUT_URL = 'https://checkout.stripe.com/fixture';

function checkoutFrame(
  input: {
    count: () => Promise<number>;
    isVisible: () => Promise<boolean>;
    fill: (value: string) => Promise<void>;
    inputValue?: () => Promise<string>;
    press?: (key: string) => Promise<void>;
    pressSequentially?: (value: string) => Promise<void>;
  },
  isDetached = () => false
): Frame {
  return {
    isDetached,
    locator: () => ({
      filter: () => ({
        first: () => input,
      }),
    }),
  } as unknown as Frame;
}

describe('hosted Stripe Sandbox fields', () => {
  it.each(['lookup', 'fill'])(
    'continues on the replacement frame when the original detaches during %s',
    async phase => {
      let detached = false;
      const detach = async () => {
        detached = phase === 'fill';
        const operation = phase === 'lookup' ? 'count' : 'fill';
        throw new Error(`locator.${operation}: Frame was detached`);
      };
      const nextFill = vi.fn().mockResolvedValue(undefined);
      const first = checkoutFrame(
        {
          count: phase === 'lookup' ? detach : async () => 1,
          isVisible: phase === 'lookup' ? detach : async () => true,
          fill: phase === 'fill' ? detach : vi.fn(),
        },
        () => detached
      );
      const replacement = checkoutFrame({
        count: async () => 1,
        isVisible: async () => true,
        fill: nextFill,
      });
      const frames = vi
        .fn()
        .mockReturnValueOnce([first])
        .mockReturnValue([replacement]);
      const page = { frames } as unknown as Page;

      await fillStripeInput(page, SELECTOR, 'synthetic field value');

      expect(frames).toHaveBeenCalledTimes(2);
      expect(nextFill).toHaveBeenCalledExactlyOnceWith('synthetic field value');
    }
  );

  it('surfaces a field error from a still-attached frame', async () => {
    const error = new Error('Stripe input refused the fill');
    const fill = vi.fn().mockRejectedValue(error);
    const frame = checkoutFrame({
      count: async () => 1,
      isVisible: async () => true,
      fill,
    });

    await expect(
      fillStripeInput(
        { frames: () => [frame] } as unknown as Page,
        SELECTOR,
        'value'
      )
    ).rejects.toThrow(error);
    expect(fill).toHaveBeenCalledTimes(1);
  });

  it('opens the ordinary Card choice once when the card form is closed', async () => {
    let formOpen = false;
    let stored = '';
    const fill = vi.fn(async (value: string) => {
      stored = value;
    });
    const click = vi.fn(async () => {
      formOpen = true;
    });
    const choice = {
      or: () => choice,
      and: () => choice,
      filter: () => choice,
      count: async () => Number(!formOpen),
      isEnabled: async () => true,
      click,
    };
    const input = checkoutFrame({
      count: async () => Number(formOpen),
      isVisible: async () => formOpen,
      fill,
      inputValue: async () => stored,
    });
    const frame = {
      ...input,
      url: () => CHECKOUT_URL,
      locator: (selector: string) => {
        if (selector === SELECTOR) return input.locator(selector);
        if (selector.startsWith('input[autocomplete'))
          return { filter: () => ({ count: async () => 0 }) };
        return choice;
      },
      getByRole: () => choice,
    };
    const page = {
      frames: () => [frame],
      url: frame.url,
    } as unknown as Page;

    const field = { name: 'card number', autocomplete: 'cc-number' } as const;
    await fillStripeInput(page, SELECTOR, '1234', field);
    await fillStripeInput(page, SELECTOR, '5678', field);

    expect(click).toHaveBeenCalledTimes(1);
    expect(fill).toHaveBeenNthCalledWith(1, '1234', { timeout: 2_000 });
    expect(fill).toHaveBeenNthCalledWith(2, '5678', { timeout: 2_000 });
  });

  it.each([true, false])(
    'uses one keyboard entry when the mask drops digits (successful: %s)',
    async successful => {
      const press = vi.fn();
      const pressSequentially = vi.fn();
      const inputValue = vi
        .fn()
        .mockResolvedValueOnce('12')
        .mockResolvedValueOnce(successful ? '12 / 34' : '12');
      const frame = {
        ...checkoutFrame({
          count: async () => 1,
          isVisible: async () => true,
          fill: vi.fn(),
          inputValue,
          press,
          pressSequentially,
        }),
        url: () => CHECKOUT_URL,
      };
      const page = { url: frame.url, frames: () => [frame] } as unknown as Page;
      const entry = fillStripeInput(page, 'input[name="cardExpiry"]', '12/34', {
        name: 'expiry',
        autocomplete: 'cc-exp',
      });

      if (successful) {
        await entry;
      } else {
        await expect(entry).rejects.toThrow(
          'expiry did not retain its entered digits'
        );
      }
      expect(press).toHaveBeenCalledExactlyOnceWith('ControlOrMeta+a', {
        timeout: 2_000,
      });
      expect(pressSequentially).toHaveBeenCalledExactlyOnceWith('12/34', {
        timeout: 2_000,
      });
      expect(inputValue).toHaveBeenCalledTimes(2);
    }
  );

  it('fills the ordinary autocomplete field only on a Stripe frame', async () => {
    const trustedFill = vi.fn();
    const unrelatedFill = vi.fn();
    const frameWithField = (origin: string, fill: typeof trustedFill) => {
      const named = checkoutFrame({
        count: async () => 0,
        isVisible: async () => false,
        fill: vi.fn(),
      });
      return {
        ...named,
        url: () => `${origin}/fixture`,
        locator: (selector: string) =>
          selector === 'input[autocomplete~="cc-number"]'
            ? {
                filter: () => ({
                  count: async () => 1,
                  isEnabled: async () => true,
                  fill,
                  inputValue: async () => '12 34',
                }),
              }
            : named.locator(selector),
      };
    };
    const page = {
      url: () => CHECKOUT_URL,
      frames: () => [
        frameWithField('https://other.example', unrelatedFill),
        frameWithField('https://js.stripe.com', trustedFill),
      ],
    } as unknown as Page;

    await fillStripeInput(page, SELECTOR, '1234', {
      name: 'card number',
      autocomplete: 'cc-number',
    });

    expect(trustedFill).toHaveBeenCalledExactlyOnceWith('1234', {
      timeout: 2_000,
    });
    expect(unrelatedFill).not.toHaveBeenCalled();
  });

  it('records validation categories without returning hosted form values', async () => {
    const expiry = document.createElement('input');
    expiry.autocomplete = 'cc-exp';
    expiry.setAttribute('aria-invalid', 'true');
    expiry.value = 'private expiry text';
    const postal = document.createElement('input');
    postal.autocomplete = 'postal-code';
    postal.required = true;
    const group = document.createElement('div');
    group.setAttribute('role', 'group');
    group.setAttribute('aria-invalid', 'true');
    const securityCode = document.createElement('input');
    securityCode.autocomplete = 'cc-csc';
    group.append(securityCode);
    const labelled = document.createElement('input');
    labelled.setAttribute('aria-invalid', 'true');
    labelled.setAttribute('aria-labelledby', 'hosted-checkout-billing-label');
    const billingLabel = document.createElement('span');
    billingLabel.id = 'hosted-checkout-billing-label';
    billingLabel.textContent = 'Name on card for a synthetic customer';
    const phone = document.createElement('input');
    phone.type = 'tel';
    phone.setAttribute('aria-invalid', 'true');
    phone.setAttribute('aria-label', 'Phone number');
    const ambiguous = document.createElement('div');
    ambiguous.setAttribute('aria-invalid', 'true');
    ambiguous.append(group.cloneNode(true), postal.cloneNode(true));
    const unknownText = document.createElement('input');
    unknownText.type = 'text';
    unknownText.autocomplete = 'organization';
    unknownText.name = 'private provider field';
    unknownText.value = 'private field value';
    unknownText.required = true;
    unknownText.setAttribute('aria-invalid', 'true');
    const unknownCheckbox = document.createElement('input');
    unknownCheckbox.type = 'checkbox';
    unknownCheckbox.setAttribute('aria-required', 'true');
    unknownCheckbox.setAttribute('aria-invalid', 'true');
    const frame = {
      url: () => CHECKOUT_URL,
      getByRole: () => ({ filter: () => ({ count: async () => 1 }) }),
      locator: () => ({
        filter: () => ({
          evaluateAll: (
            callback: (
              controls: Element[],
              fields: [string, string][]
            ) => unknown,
            fields: [string, string][]
          ) =>
            callback(
              [
                expiry,
                postal,
                group,
                labelled,
                phone,
                ambiguous,
                unknownText,
                unknownCheckbox,
              ],
              fields
            ),
        }),
      }),
    };
    const page = { url: frame.url, frames: () => [frame] } as unknown as Page;

    document.body.append(billingLabel);
    try {
      await expect(readHostedCheckoutFormProgress(page)).resolves.toEqual({
        frames: 1,
        observedFrames: 1,
        alerts: 1,
        invalidFields: 8,
        invalidControls: [
          { field: 'expiry', kind: 'input', reason: 'ariaInvalid' },
          { field: 'postalCode', kind: 'input', reason: 'required' },
          { field: 'securityCode', kind: 'group', reason: 'ariaInvalid' },
          { field: 'billingName', kind: 'input', reason: 'ariaInvalid' },
          { field: 'phone', kind: 'input', reason: 'ariaInvalid' },
          { field: 'unclassified', kind: 'group', reason: 'ariaInvalid' },
          {
            field: 'unclassified',
            kind: 'input',
            reason: 'ariaInvalid',
            inputType: 'text',
            autocomplete: 'organization',
            required: true,
            hasEntry: true,
          },
          {
            field: 'unclassified',
            kind: 'input',
            reason: 'ariaInvalid',
            inputType: 'checkbox',
            required: true,
            hasEntry: false,
          },
        ],
      });
    } finally {
      billingLabel.remove();
    }
  });
});
