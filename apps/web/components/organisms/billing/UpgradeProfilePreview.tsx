'use client';

import { ClientProviders } from '@/components/providers/ClientProviders';
import { StaticArtistPage } from '@/features/profile/StaticArtistPage';
import {
  previewArtistName,
  toPreviewArtistRecord,
  type UpgradePreview,
} from '@/lib/billing/upgrade-preview';

export interface UpgradeProfilePreviewProps {
  readonly preview: UpgradePreview;
}

/**
 * The artist's own page as fans see it, in a phone-width window that runs off
 * the bottom of the screen. It renders the live page template with the
 * artist's real identity and releases, never a sample, and is not
 * interactive: it is a picture of the page, labelled with its address.
 */
export function UpgradeProfilePreview({ preview }: UpgradeProfilePreviewProps) {
  const name = previewArtistName(preview.artist);
  return (
    <figure
      className='relative flex min-h-96 w-full flex-1 overflow-hidden rounded-t-3xl border border-b-0 border-subtle bg-page'
      data-testid='upgrade-profile-preview'
    >
      <figcaption className='sr-only'>
        {`${name}'s page at jov.ie/${preview.artist.username}`}
      </figcaption>
      <div className='pointer-events-none absolute inset-0' inert aria-hidden>
        <ClientProviders forceSignedOutDefaults skipCoreProviders>
          <StaticArtistPage
            presentation='compact-preview'
            showPreviewLabel={false}
            mode='profile'
            artist={toPreviewArtistRecord(preview.artist)}
            socialLinks={[]}
            contacts={[]}
            subtitle=''
            showBackButton={false}
            showFooter={false}
            allowFanCapture={false}
            hideMoreMenu
            releases={preview.releases}
          />
        </ClientProviders>
      </div>
    </figure>
  );
}
