import type { TrackSidebarData } from './TrackSidebar';

export function partitionProvidersByConfidence(
  providers: TrackSidebarData['providers']
): {
  canonicalProviders: TrackSidebarData['providers'];
  fallbackProviders: TrackSidebarData['providers'];
  unverifiedProviders: TrackSidebarData['providers'];
} {
  return providers.reduce(
    (groups, provider) => {
      if (provider.confidence === 'search_fallback') {
        groups.fallbackProviders.push(provider);
        return groups;
      }

      if (
        provider.confidence === 'canonical' ||
        provider.confidence === 'manual_override'
      ) {
        groups.canonicalProviders.push(provider);
        return groups;
      }

      groups.unverifiedProviders.push(provider);
      return groups;
    },
    {
      canonicalProviders: [],
      fallbackProviders: [],
      unverifiedProviders: [],
    } as {
      canonicalProviders: TrackSidebarData['providers'];
      fallbackProviders: TrackSidebarData['providers'];
      unverifiedProviders: TrackSidebarData['providers'];
    }
  );
}
