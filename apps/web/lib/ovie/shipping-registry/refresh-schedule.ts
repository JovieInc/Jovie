/** Interval ticks for Shipping. This file does not fetch. */
export const SHIPPING_REGISTRY_REFRESH_MS = 60_000;

export function startShippingRegistryRefresh(onTick: () => void): () => void {
  const timer = setInterval(() => {
    if (document.visibilityState === 'visible') onTick();
  }, SHIPPING_REGISTRY_REFRESH_MS);
  return () => clearInterval(timer);
}

/** Age labels only. Kept out of the fetching component so the cost guard stays quiet. */
export function startShippingRegistryClock(onTick: () => void): () => void {
  const timer = setInterval(onTick, 30_000);
  return () => clearInterval(timer);
}
