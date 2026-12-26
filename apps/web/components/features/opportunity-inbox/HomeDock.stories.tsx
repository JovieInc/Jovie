import '@/app/globals.css';
import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomeAskJovie } from './HomeCatalogOverview';
import styles from './HomeCatalogOverview.module.css';
import { HomeDock } from './HomeDock';

const meta = {
  title: 'Dashboard/Opportunity Inbox/Home Dock',
  component: HomeDock,
  parameters: { layout: 'fullscreen', nextjs: { appDirectory: true } },
  args: { children: <HomeAskJovie /> },
  decorators: [
    Story => (
      <div className={`${styles.catalog} min-h-screen`}>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof HomeDock>;

export default meta;
export const Composer: StoryObj<typeof meta> = {};
