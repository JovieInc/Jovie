import '../../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { PresencePhotoSyncRail } from '@/app/app/(shell)/profiles/PresencePhotoSyncRail';
import type {
  ProfilesWorkspaceData,
  ProfileWorkspaceSurfaceRow,
} from './types';

const identityPhoto = {
  url: 'https://cdn.jov.ie/fixtures/platform-avatar.png',
  source: 'public_metadata' as const,
  kind: 'profile' as const,
  observedAt: '2026-07-01T00:00:00.000Z',
  freshness: 'current' as const,
  verified: false,
};

const row: ProfileWorkspaceSurfaceRow = {
  id: 'youtube',
  rowType: 'surface',
  kind: 'social',
  platform: 'youtube',
  label: 'YouTube',
  handle: '@unmarkedpavement',
  url: 'https://youtube.com/@unmarkedpavement',
  trackedUrl: null,
  qualificationStatus: 'qualified',
  isOfficial: true,
  monitoringState: 'active',
  rank: null,
  previousRank: null,
  lastObservedAt: '2026-07-01T00:00:00.000Z',
  identityPhoto,
};

const data: ProfilesWorkspaceData = {
  profileId: 'story-profile',
  artist: {
    name: 'Unmarked Pavement',
    username: 'unmarkedpavement',
    avatarUrl: 'https://cdn.jov.ie/fixtures/canonical-avatar.png',
    isPublic: true,
  },
  rows: [row],
  monitoringLimit: 5,
  monitoredCount: 1,
  qualifiedShare: 1,
  bestJovieRank: null,
  lastObservedAt: '2026-07-01T00:00:00.000Z',
  providerAvailable: true,
};

function RailFrame({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <div
      className='dark min-h-screen bg-base p-4 text-primary-token'
      data-testid='presence-photo-sync-story-frame'
    >
      <div className='ml-auto w-(--app-shell-sidebar-width) max-w-full border-l border-subtle bg-surface-0'>
        {children}
      </div>
    </div>
  );
}

const meta = {
  title: 'Features/Presence/Photo Sync Rail',
  component: PresencePhotoSyncRail,
  parameters: {
    layout: 'fullscreen',
    themes: { themeOverride: 'dark' },
  },
  decorators: [
    Story => (
      <RailFrame>
        <Story />
      </RailFrame>
    ),
  ],
} satisfies Meta<typeof PresencePhotoSyncRail>;

export default meta;
type Story = StoryObj<typeof meta>;

export const MismatchReadyToApply: Story = {
  args: {
    data,
    row,
    onClose: () => undefined,
  },
};

export const StaleNeedsRefresh: Story = {
  args: {
    data,
    row: {
      ...row,
      identityPhoto: {
        ...identityPhoto,
        freshness: 'stale',
        observedAt: '2026-06-01T00:00:00.000Z',
      },
    },
    onClose: () => undefined,
  },
};

export const MissingNeedsAddPhoto: Story = {
  args: {
    data: {
      ...data,
      artist: { ...data.artist, avatarUrl: null },
    },
    row,
    onClose: () => undefined,
  },
};
