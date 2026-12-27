import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PlatformConnectionsClient } from './PlatformConnectionsClient';

const meta = {
  title: 'Admin/Platform Connections/Workspace',
  component: PlatformConnectionsClient,
  parameters: { layout: 'fullscreen' },
  decorators: [
    Story => (
      <div className='p-4'>
        <Story />
      </div>
    ),
  ],
  args: {
    spotifyStatus: {
      connected: true,
      healthy: true,
      source: 'database',
      clerkUserId: 'user_1',
      accountLabel: 'Jovie Publisher',
      approvedScopes: [],
      missingScopes: [],
      updatedAt: '2026-08-18T12:00:00.000Z',
      error: null,
    },
    currentUser: {
      hasSpotify: true,
      label: 'Jovie Publisher',
      missingScopes: [],
    },
  },
} satisfies Meta<typeof PlatformConnectionsClient>;

export default meta;
type Story = StoryObj<typeof meta>;

export const SpotifyPublisher: Story = {};

export const NeedsConfiguration: Story = {
  args: {
    spotifyStatus: {
      connected: false,
      healthy: false,
      source: 'missing',
      clerkUserId: null,
      accountLabel: null,
      approvedScopes: [],
      missingScopes: ['playlist-modify-public'],
      updatedAt: null,
      error: 'Playlist Spotify publisher is not configured.',
    },
    currentUser: {
      hasSpotify: false,
      label: null,
      missingScopes: ['playlist-modify-public'],
    },
  },
};

export const Narrow: Story = {
  parameters: { viewport: { defaultViewport: 'mobile1' } },
};
