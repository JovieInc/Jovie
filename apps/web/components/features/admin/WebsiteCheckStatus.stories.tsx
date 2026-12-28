import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { WebsiteCheckStatus } from './WebsiteCheckStatus';

const meta = {
  title: 'Admin/WebsiteCheckStatus',
  component: WebsiteCheckStatus,
  parameters: { themes: { themeOverride: 'dark' } },
} satisfies Meta<typeof WebsiteCheckStatus>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { publishedAt: '2026-12-25T20:05:00.000Z' },
};
export const Offline: Story = { args: { publishedAt: null } };
