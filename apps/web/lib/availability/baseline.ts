// @queue-drift-baseline {"baseline":"apps/web/data/product-truth/availability-baseline.json","semantic":"combine-safe"}
import baselineJson from '@/data/product-truth/availability-baseline.json';
import { type AvailabilityBaseline, isDoorId } from './resolve';

/** Day-zero baseline: every door the served build reached (JOV-17788). */
export const AVAILABILITY_BASELINE: AvailabilityBaseline = (() => {
  const raw = baselineJson as AvailabilityBaseline;
  if (raw.schema !== 'jovie-availability-baseline/v1') {
    throw new Error(
      `unexpected availability baseline schema: ${String(raw.schema)}`
    );
  }
  for (const door of raw.grandfathered) {
    if (!isDoorId(door))
      throw new Error(`malformed door id in baseline: ${door}`);
  }
  return raw;
})();
