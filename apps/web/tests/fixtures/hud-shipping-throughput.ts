import { unknownProjection } from '@/lib/ovie/shipping-state';

export function shippingThroughputResponse(
  mergesPerDay7d: number,
  wowGrowth: number | null
) {
  const now = new Date().toISOString();
  const projection = unknownProjection({
    sequence: 1,
    observationTimestamp: now,
    emissionTimestamp: now,
    latencyMs: 0,
    publishing: true,
    lastError: null,
  });
  const delivery = projection.delivery;
  return Response.json({
    ...projection,
    state: 'partial',
    delivery: {
      ...delivery,
      merges: { ...delivery.merges, mergesPerDay7d, wowGrowth },
    },
  });
}
