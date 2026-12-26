import '@/app/globals.css';
import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomeCatalogOverview } from './HomeCatalogOverview';
import { HOME_CATALOG_FIXTURE } from './home-catalog.fixtures';
import { HomeCatalogSkeleton } from './OpportunityInboxRouteSkeleton';

const meta = {
  title: 'Dashboard/Opportunity Inbox/Home Catalog Overview',
  component: HomeCatalogOverview,
  parameters: { layout: 'fullscreen' },
  args: { catalog: HOME_CATALOG_FIXTURE },
  render: args => (
    <div className='system-b-opportunity-inbox-page min-h-screen bg-(--app-shell-content-surface)'>
      <HomeCatalogOverview {...args} />
    </div>
  ),
} satisfies Meta<typeof HomeCatalogOverview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Desktop: Story = {};

export const Mobile: Story = {
  parameters: { viewport: { defaultViewport: 'mobile1' } },
};

export const Loading: Story = {
  render: () => (
    <div className='system-b-opportunity-inbox-page min-h-screen bg-(--app-shell-content-surface)'>
      <HomeCatalogSkeleton />
    </div>
  ),
};
