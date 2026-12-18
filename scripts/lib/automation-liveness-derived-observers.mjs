import { observeProdBlockingShippingStall } from './observe-prod-blocking-shipping-stall.mjs';
import { observeVercelProductionErrorStreak } from './vercel-production-error-streak.mjs';

export const DERIVED_RECEIPT_OBSERVERS = {
  'vercel-production-error-streak': observeVercelProductionErrorStreak,
  'prod-blocking-shipping-stall': observeProdBlockingShippingStall,
};
