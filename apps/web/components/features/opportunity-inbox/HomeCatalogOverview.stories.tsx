import '@/app/globals.css';
import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomeCatalogOverview } from './HomeCatalogOverview';
import { HOME_CATALOG_FIXTURE } from './home-catalog.fixtures';

const meta = {
  title: 'Dashboard/Opportunity Inbox/Home Catalog Overview',
  component: HomeCatalogOverview,
  parameters: { layout: 'fullscreen' },
  args: { catalog: HOME_CATALOG_FIXTURE },
  render: args => (
    <div className='flex min-h-screen flex-col bg-(--app-shell-content-surface) px-4 py-5'>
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
