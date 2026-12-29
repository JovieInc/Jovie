import type { ComponentProps } from 'react';
import { vi } from 'vitest';
import type { ProfileAboutTab as ProfileAboutTabComponent } from '@/features/dashboard/organisms/profile-contact-sidebar/ProfileAboutTab';

export const updateAllowProfilePhotoDownloads = vi
  .fn<(value: boolean) => Promise<void>>()
  .mockResolvedValue(undefined);
export const updateShowOldReleases = vi
  .fn<(value: boolean) => Promise<void>>()
  .mockResolvedValue(undefined);

export function ProfileAboutTab({
  bio,
  location,
  onBioChange,
  onLocationChange,
  allowPhotoDownloads,
  showOldReleases,
  settingsActions,
}: ComponentProps<typeof ProfileAboutTabComponent>) {
  return (
    <div>
      <output data-testid='bio-value'>{bio}</output>
      <output data-testid='location-value'>{location}</output>
      <button type='button' onClick={() => onBioChange?.('Bio A')}>
        Set bio A
      </button>
      <button type='button' onClick={() => onBioChange?.('Bio B')}>
        Set bio B
      </button>
      <button type='button' onClick={() => onBioChange?.('Bio C')}>
        Set bio C
      </button>
      <button type='button' onClick={() => onBioChange?.('')}>
        Empty bio
      </button>
      <button type='button' onClick={() => onLocationChange?.('Seattle, WA')}>
        Set location
      </button>
      {settingsActions ? (
        <>
          <button
            type='button'
            role='switch'
            aria-label='Allow profile photo downloads'
            aria-checked={allowPhotoDownloads}
            onClick={() =>
              settingsActions.onAllowPhotoDownloadsChange(!allowPhotoDownloads)
            }
          >
            Photo downloads
          </button>
          <button
            type='button'
            role='switch'
            aria-label='Show old releases'
            aria-checked={showOldReleases}
            onClick={() =>
              settingsActions.onShowOldReleasesChange(!showOldReleases)
            }
          >
            Old releases
          </button>
        </>
      ) : null}
    </div>
  );
}

export function ProfileLinkList({
  links,
  onRemoveLink,
}: {
  links: Array<{ id: string; title: string }>;
  onRemoveLink: (id: string) => void;
}) {
  return (
    <div data-testid='links'>
      {links.map(link => (
        <div key={link.id} data-testid={`link-${link.id}`}>
          <span>{link.title}</span>
          <button type='button' onClick={() => onRemoveLink(link.id)}>
            Remove {link.id}
          </button>
        </div>
      ))}
    </div>
  );
}
