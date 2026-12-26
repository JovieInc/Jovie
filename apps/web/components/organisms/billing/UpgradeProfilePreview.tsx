'use client';

import '../../../styles/system-b-app.css';
import { OnboardingPagePreview } from '@/components/features/onboarding/OnboardingLiveStep';
import { ClientProviders } from '@/components/providers/ClientProviders';
import {
  previewArtistName,
  type UpgradePreview,
} from '@/lib/billing/upgrade-preview';

export interface UpgradeProfilePreviewProps {
  readonly preview: UpgradePreview;
}

/** The same inert preview as the live step, also on standalone billing routes. */
export function UpgradeProfilePreview({ preview }: UpgradeProfilePreviewProps) {
  const name = previewArtistName(preview.artist);
  return (
    <ClientProviders forceSignedOutDefaults skipCoreProviders>
      <OnboardingPagePreview
        preview={preview}
        showReleases
        upgradeLabel={`${name}'s page at jov.ie/${preview.artist.username}`}
      />
    </ClientProviders>
  );
}
