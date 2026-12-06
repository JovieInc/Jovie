import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  dehydrate,
  QueryClient,
  QueryClientProvider,
} from '@tanstack/react-query';
import { expect, within } from 'storybook/test';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import { HydrateClient } from '@/lib/queries/HydrateClient';
import { queryKeys } from '@/lib/queries/keys';
import { AdminAssetsPageWrapper } from './AdminAssetsPageWrapper';
import { assets } from './story-fixtures';

const storyQueryClient = new QueryClient({
  defaultOptions: { queries: { retry: false, staleTime: Infinity } },
});

const meta = {
  title: 'Admin/Tables/AssetsPageWrapper',
  component: AdminAssetsPageWrapper,
  parameters: { layout: 'fullscreen' },
  decorators: [
    Story => (
      <HeaderActionsProvider>
        <QueryClientProvider client={storyQueryClient}>
          <div className='h-160 bg-base text-primary-token'>
            <Story />
          </div>
        </QueryClientProvider>
      </HeaderActionsProvider>
    ),
  ],
  args: {
    assets,
    pageSize: 20,
    total: assets.length,
    search: '',
    sort: 'created_desc',
    type: 'all',
    issues: 'all',
    verified: 'all',
  },
} satisfies Meta<typeof AdminAssetsPageWrapper>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const HydratedAssets: Story = {
  args: { assets: [], total: 0 },
  decorators: [
    function HydratedAssetsDecorator(Story) {
      const key = queryKeys.adminAssets.list({
        pageSize: 20,
        search: '',
        sort: 'created_desc',
        type: 'all',
        issues: 'all',
        verified: 'all',
      });
      const serverCache = new QueryClient();
      serverCache.setQueryData(key, {
        pages: [{ rows: assets, total: assets.length }],
        pageParams: [1],
      });
      return (
        <HydrateClient state={dehydrate(serverCache)}>
          <Story />
        </HydrateClient>
      );
    },
  ],
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('cell', { name: /Signal Bloom.*Album/ })
    ).toBeVisible();
  },
};
