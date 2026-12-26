import { expect, it, vi } from 'vitest';
import {
  makeSubscriptionFields,
  mockStripeInvoices,
  mockStripePrices,
  mockStripeSubscriptions,
  PRICE_MAX_MONTHLY,
  PRICE_PRO_MONTHLY,
  resetPlanChangeMocks,
} from './plan-change.test-utils';

vi.mock('@/lib/env-server', () => ({ env: { STRIPE_SALES_TAX: 'added' } }));
const { executePlanChange, previewPlanChange } = await import(
  '@/lib/stripe/plan-change'
);

it('uses automatic tax for both the upgrade quote and the applied change', async () => {
  resetPlanChangeMocks();
  const price = await mockStripePrices.retrieve(PRICE_MAX_MONTHLY);
  mockStripePrices.retrieve.mockResolvedValue({
    ...price,
    tax_behavior: 'exclusive',
  });
  const sub = makeSubscriptionFields({
    items: {
      data: [
        {
          id: 'si_test',
          price: { id: PRICE_PRO_MONTHLY, tax_behavior: 'exclusive' },
        },
      ],
    },
  });
  mockStripeSubscriptions.list.mockResolvedValue({ data: [sub] });
  mockStripeSubscriptions.retrieve.mockResolvedValue(sub);
  mockStripeSubscriptions.update.mockResolvedValue(sub);
  mockStripeInvoices.createPreview.mockResolvedValue({
    automatic_tax: { enabled: true, status: 'complete' },
    amount_due: 2190,
    currency: 'usd',
  });
  const newPriceId = PRICE_MAX_MONTHLY;
  const quote = await previewPlanChange({ customerId: 'cus_test', newPriceId });
  expect(quote?.immediateAmount).toBe(2190);
  const taxed = expect.objectContaining({ automatic_tax: { enabled: true } });
  expect(mockStripeInvoices.createPreview).toHaveBeenCalledWith(taxed);
  const result = await executePlanChange({
    subscriptionId: sub.id,
    newPriceId,
  });
  expect(result.success).toBe(true);
  expect(mockStripeSubscriptions.update).toHaveBeenCalledWith(sub.id, taxed);
});
