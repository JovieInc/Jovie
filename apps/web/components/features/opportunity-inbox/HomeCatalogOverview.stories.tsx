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
  decorators: [
    Story => (
      <div className='h-dvh overflow-y-auto bg-(--app-shell-content-surface) px-2 lg:px-0'>
        <div className='system-b-opportunity-inbox-page'>
          <Story />
        </div>
      </div>
    ),
  ],
} satisfies Meta<typeof HomeCatalogOverview>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Desktop: Story = {};

export const Mobile: Story = {
  parameters: { viewport: { defaultViewport: 'mobile1' } },
};

export const Loading: Story = {
  render: () => <HomeCatalogSkeleton />,
};
