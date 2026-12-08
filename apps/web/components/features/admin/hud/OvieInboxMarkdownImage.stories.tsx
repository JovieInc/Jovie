import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { OvieInboxMarkdownImage } from './OvieInboxMarkdownImage';

const meta = {
  title: 'Features/Admin/Hud/OvieInboxMarkdownImage',
  component: OvieInboxMarkdownImage,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof OvieInboxMarkdownImage>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Placeholder proxy path; Storybook does not hit the founder upload route. */
export const ProxyPathPreview: Story = {
  args: {
    src: '/api/admin/hud/linear-upload/asset/c4f0f8d0-pen-draft-chat-pitch-cards.png',
    alt: 'chat-pitch-cards',
  },
};
