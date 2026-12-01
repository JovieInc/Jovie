'use client';

import type { ReactNode } from 'react';
import type { PreviewPanelData } from '@/app/app/(shell)/dashboard/PreviewPanelContext';
import { SocialIcon } from '@/components/atoms/SocialIcon';
import {
  DrawerPropertyRow,
  DrawerSection,
} from '@/components/molecules/drawer';
import { PROVIDER_LABELS } from '@/features/dashboard/atoms/DspProviderIcon';
import {
  dedupeLinks,
  extractHandleFromUrl,
  getSocialDisplayName,
} from '@/lib/utils/social-platform';

/** One label column for every property row, so values share a left edge. */
const PROPERTY_LABEL_WIDTH = 96;
const LINK_PREVIEW_LIMIT = 6;

interface PropertyRowItem {
  readonly id: string;
  readonly label: ReactNode;
  readonly value: ReactNode;
}

function PropertyRows({ rows }: { readonly rows: readonly PropertyRowItem[] }) {
  return (
    <div className='space-y-0.5'>
      {rows.map(row => (
        <div key={row.id} data-property-row={row.id}>
          <DrawerPropertyRow
            label={row.label}
            value={row.value}
            labelWidth={PROPERTY_LABEL_WIDTH}
            valueClassName='truncate'
          />
        </div>
      ))}
    </div>
  );
}

function linkHost(url: string): string {
  try {
    return new URL(url).hostname.replace(/^www\./, '');
  } catch {
    return url;
  }
}

/** Facts the preview already carries; empty facts are left out, not blanked. */
export function buildProfileDetailRows(
  data: Pick<
    PreviewPanelData,
    'location' | 'hometown' | 'activeSinceYear' | 'genres' | 'dspConnections'
  >
): PropertyRowItem[] {
  const rows: PropertyRowItem[] = [];
  const location = data.location?.trim();
  const hometown = data.hometown?.trim();
  const genres = (data.genres ?? []).map(genre => genre.trim()).filter(Boolean);
  if (location)
    rows.push({ id: 'location', label: 'Location', value: location });
  if (hometown)
    rows.push({ id: 'hometown', label: 'Hometown', value: hometown });
  if (data.activeSinceYear) {
    rows.push({
      id: 'active-since',
      label: 'Active Since',
      value: String(data.activeSinceYear),
    });
  }
  if (genres.length > 0) {
    rows.push({ id: 'genres', label: 'Genres', value: genres.join(', ') });
  }
  const { spotify, appleMusic } = data.dspConnections;
  if (spotify.connected) {
    rows.push({
      id: 'spotify',
      label: PROVIDER_LABELS.spotify,
      value: spotify.artistName || 'Connected',
    });
  }
  if (appleMusic.connected) {
    rows.push({
      id: 'apple-music',
      label: PROVIDER_LABELS.apple_music,
      value: appleMusic.artistName || 'Connected',
    });
  }
  return rows;
}

/** Visible links as icon + platform rows, valued by handle or host. */
export function buildProfileLinkRows(
  links: PreviewPanelData['links']
): PropertyRowItem[] {
  return dedupeLinks(links.filter(link => link.isVisible)).map(link => {
    const handle = extractHandleFromUrl(link.url);
    return {
      id: link.id,
      label: (
        <span className='flex min-w-0 items-center gap-1.5'>
          <SocialIcon
            platform={link.platform}
            className='h-3 w-3 shrink-0 text-tertiary-token'
          />
          <span className='truncate'>
            {getSocialDisplayName(link.platform)}
          </span>
        </span>
      ),
      value: handle ? `@${handle}` : linkHost(link.url),
    };
  });
}

/**
 * Linear-style property sections under the profile summary. Each section
 * renders only when the profile has something to show, so a new profile
 * ends cleanly after its stats instead of stretching empty rows.
 */
export function ProfileRailDetails({
  previewData,
}: Readonly<{ previewData: PreviewPanelData }>) {
  const detailRows = buildProfileDetailRows(previewData);
  const linkRows = buildProfileLinkRows(previewData.links);
  const shownLinks = linkRows.slice(0, LINK_PREVIEW_LIMIT);
  const hiddenLinkCount = linkRows.length - shownLinks.length;

  return (
    <>
      {detailRows.length > 0 ? (
        <DrawerSection
          title='Details'
          collapsible={false}
          sectionKind='details'
          testId='profile-rail-details'
        >
          <PropertyRows rows={detailRows} />
        </DrawerSection>
      ) : null}
      {shownLinks.length > 0 ? (
        <DrawerSection
          title='Links'
          collapsible={false}
          sectionKind='links'
          testId='profile-rail-links'
          actions={
            <span className='text-2xs leading-4 tabular-nums text-tertiary-token'>
              {linkRows.length}
            </span>
          }
        >
          <PropertyRows rows={shownLinks} />
          {hiddenLinkCount > 0 ? (
            <p className='pt-1 text-2xs leading-4 text-tertiary-token'>
              {hiddenLinkCount} more in Identity
            </p>
          ) : null}
        </DrawerSection>
      ) : null}
    </>
  );
}
