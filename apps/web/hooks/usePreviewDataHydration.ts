'use client';

import { useEffect } from 'react';
import type { DashboardData } from '@/app/app/(shell)/dashboard/actions/dashboard-data';
import {
  type PreviewPanelData,
  usePreviewPanelData,
  usePreviewPanelState,
} from '@/app/app/(shell)/dashboard/PreviewPanelContext';
import { mergePreviewPanelHydration } from '@/lib/profile/preview-panel-optimistic';
import { getHometownFromSettings } from '@/types/db';

// Chat and profile settings own different panel hosts and link sources.
export function usePreviewDataHydration(
  selectedProfile: DashboardData['selectedProfile'],
  previewLinks: PreviewPanelData['links'],
  dspConnections: PreviewPanelData['dspConnections']
) {
  const { previewData, setPreviewData } = usePreviewPanelData();
  const { isOpen } = usePreviewPanelState();
  // A scope reset can batch with the first hydration, leaving null → null.
  // Retry on opening an empty panel even if cached links never change.
  const previewCleared = previewData == null;
  const openedEmpty = isOpen && previewCleared;

  useEffect(() => {
    if (!selectedProfile) return;
    const canonicalUsername =
      selectedProfile.usernameNormalized ?? selectedProfile.username;
    const incoming = {
      username: canonicalUsername,
      displayName: selectedProfile.displayName ?? canonicalUsername,
      avatarUrl: selectedProfile.avatarUrl ?? null,
      isVerified: selectedProfile.isVerified === true,
      bio: selectedProfile.bio ?? null,
      genres: selectedProfile.genres ?? null,
      location: selectedProfile.location ?? null,
      hometown: getHometownFromSettings(selectedProfile.settings) ?? null,
      activeSinceYear: selectedProfile.activeSinceYear ?? null,
      profileEditVersion: selectedProfile.profileEditVersion,
      links: previewLinks,
      profilePath: `/${canonicalUsername}`,
      dspConnections,
    };
    // Functional merge keeps concurrent optimistic rail paints from snapping
    // back to a stale dashboard snapshot when links/profile props refresh.
    setPreviewData(current => mergePreviewPanelHydration(current, incoming));
  }, [
    dspConnections,
    openedEmpty,
    previewCleared,
    previewLinks,
    selectedProfile,
    setPreviewData,
  ]);
}
