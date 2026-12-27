'use client';

/**
 * Data sources for the command palette: registry commands, releases and artist
 * search, plus the pending/error state the palette announces. Extracted from
 * CmdKPalette so the component file stays inside its size budget.
 */

import { useEffect, useMemo, useSyncExternalStore } from 'react';
import { useDoorVisibility } from '@/lib/availability/AvailabilitySnapshotProvider';
import { filterSkillsHidingBrokenAlbumArt } from '@/lib/chat/album-art-capability';
import type { EntityRef } from '@/lib/commands/entities';
import { resolveEntityHref } from '@/lib/commands/entity-routing';
import { rankPaletteReleases } from '@/lib/commands/palette-ranking';
import {
  type Command,
  commandsForSurface,
  type NavCommand,
  type SkillCommand,
} from '@/lib/commands/registry';
import { useAppFlag } from '@/lib/flags/client';
import { useArtistSearchQuery } from '@/lib/queries/useArtistSearchQuery';
import { useChatCapabilitiesQuery } from '@/lib/queries/useChatCapabilitiesQuery';
import { useReleasesQuery } from '@/lib/queries/useReleasesQuery';
import {
  artistResultToEntityRef,
  type ReleaseLikeRow,
  releaseRowMatches,
  releaseRowToEntityRef,
} from '../jovie/components/entity-mappers';
import { buildRegistrySections } from './SharedCommandPalette';

const SEARCH_TIMEOUT_MS = 10_000;
function subscribeConnectivity(update: () => void) {
  window.addEventListener('online', update);
  window.addEventListener('offline', update);
  return () => {
    window.removeEventListener('online', update);
    window.removeEventListener('offline', update);
  };
}

export function useCmdkData(
  profileId: string,
  query: string,
  open: boolean,
  operatorMode = false
) {
  const offline = useSyncExternalStore(
    subscribeConnectivity,
    () => navigator.onLine === false,
    () => false
  );
  const enabled = open && !operatorMode && !offline;
  const youtubeWorkspaceNav = useAppFlag('YOUTUBE_WORKSPACE_NAV');
  const jovieWorkNav = useAppFlag('JOVIE_WORK_NAV');
  const doorVisibility = useDoorVisibility();
  const commands = useMemo<readonly Command[]>(
    () =>
      commandsForSurface(
        'cmdk',
        { youtubeWorkspaceNav, jovieWorkNav },
        doorVisibility
      ),
    [youtubeWorkspaceNav, jovieWorkNav, doorVisibility]
  );
  const { data: chatCapabilities } = useChatCapabilitiesQuery({
    profileId,
    enabled,
  });
  const skills = useMemo(
    () =>
      filterSkillsHidingBrokenAlbumArt(
        commands.filter((c): c is SkillCommand => c.kind === 'skill'),
        chatCapabilities?.tools.albumArt
      ),
    [chatCapabilities?.tools.albumArt, commands]
  );
  const navs = useMemo(
    () => commands.filter((c): c is NavCommand => c.kind === 'nav'),
    [commands]
  );

  const releases = useReleasesQuery(profileId, {
    enabled,
    timeoutMs: SEARCH_TIMEOUT_MS,
  });
  const releaseData = releases.data;
  const releaseEntities = useMemo<EntityRef[]>(
    () =>
      rankPaletteReleases(
        (releaseData ?? []).filter(r =>
          releaseRowMatches(r as ReleaseLikeRow, query.trim().toLowerCase())
        )
      ).map(r =>
        releaseRowToEntityRef(r as ReleaseLikeRow, {
          includeWorkflowStatus: true,
        })
      ),
    [releaseData, query]
  );

  const artistSearch = useArtistSearchQuery({
    limit: 8,
    minQueryLength: 1,
    lookupPolicy: { timeout: SEARCH_TIMEOUT_MS, retries: 0 },
  });
  const artistSearchSearch = artistSearch.search;
  const artistSearchClear = artistSearch.clear;
  useEffect(() => {
    // Only clear the remote request. The palette owns the user's draft.
    // Re-enabling the queries on reconnect searches the latest draft.
    if (enabled) artistSearchSearch(query);
    else artistSearchClear();
  }, [query, artistSearchSearch, artistSearchClear, enabled]);
  const artistEntities = useMemo<EntityRef[]>(
    () =>
      artistSearch.results
        .map(artistResultToEntityRef)
        .filter(entity => resolveEntityHref(entity) !== null),
    [artistSearch.results]
  );

  const sections = useMemo(
    () =>
      buildRegistrySections(
        query,
        skills,
        navs,
        releaseEntities,
        artistEntities
      ),
    [query, skills, navs, releaseEntities, artistEntities]
  );

  const hasArtistQuery = query.trim().length > 0;
  const isSearching =
    releases.isLoading ||
    releases.isFetching ||
    (hasArtistQuery &&
      (artistSearch.query.trim() !== query.trim() ||
        artistSearch.isPending ||
        artistSearch.state === 'loading'));
  const hasSearchError =
    releases.isError || (hasArtistQuery && artistSearch.state === 'error');
  const retrySearch = () => {
    if (releases.isError) void releases.refetch();
    if (hasArtistQuery && artistSearch.state === 'error') {
      artistSearch.searchImmediate(query);
    }
  };

  return {
    sections,
    isSearching: enabled && isSearching,
    hasSearchError: enabled && hasSearchError,
    isOffline: open && !operatorMode && offline,
    retrySearch,
  };
}
