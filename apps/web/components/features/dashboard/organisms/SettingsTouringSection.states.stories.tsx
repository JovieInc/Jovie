import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { dehydrate } from '@tanstack/react-query';
import type { ReactNode } from 'react';
import { expect, within } from 'storybook/test';
import {
  createDashboardQueryClient,
  DashboardStoryProviders,
} from '@/.storybook/dashboard-fixtures';
import { HydrateClient } from '@/lib/queries/HydrateClient';
import { queryKeys } from '@/lib/queries/keys';
import { SettingsTouringSection } from './SettingsTouringSection';

const PROFILE_ID = 'story-profile';

const CONNECTED = {
  connected: true,
  artistName: 'Sasha Waves',
  lastSyncedAt: '2026-10-14T00:00:00.000Z',
  hasApiKey: true,
};

const LONG_NAME = {
  connected: true,
  artistName:
    'An Extremely Long Artist Name That Has To Truncate Inside The Connection Pill',
  lastSyncedAt: '2026-10-14T00:00:00.000Z',
  hasApiKey: true,
};

const NOT_CONNECTED = {
  connected: false,
  artistName: null,
  lastSyncedAt: null,
  hasApiKey: false,
};

function withConnection(connection: object, dir: 'ltr' | 'rtl' = 'ltr') {
  return function ConnectionDecorator(Story: () => ReactNode) {
    const client = createDashboardQueryClient();
    client.setQueryData(queryKeys.tourDates.connection(PROFILE_ID), connection);
    return (
      <DashboardStoryProviders queryClient={client}>
        <div dir={dir} className='w-2xl max-w-full'>
          <Story />
        </div>
      </DashboardStoryProviders>
    );
  };
}

const meta = {
  title: 'Dashboard/Organisms/SettingsTouringSection States',
  component: SettingsTouringSection,
  parameters: { layout: 'padded' },
  args: { profileId: PROFILE_ID },
} satisfies Meta<typeof SettingsTouringSection>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = { decorators: [withConnection(NOT_CONNECTED)] };

export const Partial: Story = { decorators: [withConnection(CONNECTED)] };

export const LongContent: Story = { decorators: [withConnection(LONG_NAME)] };

export const Rtl: Story = { decorators: [withConnection(CONNECTED, 'rtl')] };

export const HydratedConnection: Story = {
  decorators: [
    function HydratedConnectionDecorator(Story) {
      const serverCache = createDashboardQueryClient();
      serverCache.setQueryData(
        queryKeys.tourDates.connection(PROFILE_ID),
        CONNECTED
      );
      return (
        <DashboardStoryProviders queryClient={createDashboardQueryClient()}>
          <HydrateClient state={dehydrate(serverCache)}>
            <Story />
          </HydrateClient>
        </DashboardStoryProviders>
      );
    },
  ],
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByText(CONNECTED.artistName)
    ).toBeVisible();
  },
};
