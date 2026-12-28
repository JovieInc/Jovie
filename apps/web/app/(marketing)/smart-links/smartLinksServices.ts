import { DSP_REGISTRY } from '@/lib/dsp-registry';

const DIAL_SERVICE_IDS = [
  'spotify',
  'apple_music',
  'youtube_music',
  'soundcloud',
] as const;

export type SmartLinksServiceId = (typeof DIAL_SERVICE_IDS)[number];

/** A service's name as the registry spells it, such as "Apple Music". */
export function serviceName(id: SmartLinksServiceId): string {
  const entry = DSP_REGISTRY.find(service => service.key === id);
  if (!entry) throw new Error(`Service missing from the registry: ${id}`);
  return entry.name;
}

/** The services on the dial and the route's places, in their order. */
export const SMART_LINKS_SERVICES = DIAL_SERVICE_IDS.map(id => ({
  id,
  label: serviceName(id),
}));
