import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { expect, within } from 'storybook/test';
import { connectedAccount } from '../../../../../.storybook/platform-connections-page-mock';
import { PlatformConnectionsClient } from './PlatformConnectionsClient';
import AdminPlatformConnectionsPage from './page';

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
  args: connectedAccount,
} satisfies Meta<typeof PlatformConnectionsClient>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ConnectedWorkspace: Story = {
  loaders: [async () => ({ page: await AdminPlatformConnectionsPage() })],
  render: (_args, { loaded }) => <>{loaded.page as ReactNode}</>,
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByRole('link', { name: 'Manage account integrations' })
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Reconnect Spotify' })
    ).toBeVisible();
    await expect(canvas.queryByText('Playlist Engine')).toBeNull();
  },
};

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
