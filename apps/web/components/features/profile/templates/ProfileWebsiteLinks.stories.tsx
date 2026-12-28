import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  ProfileWebsiteLinks,
  WebsiteLinksContext,
} from './ProfileWebsiteLinks';

const meta = {
  title: 'Profile/ProfileWebsiteLinks',
  component: ProfileWebsiteLinks,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof ProfileWebsiteLinks>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  decorators: [
    Story => (
      <WebsiteLinksContext
        value={[
          { id: 'shop', href: '/out/w_abcdefghijklmnop', title: 'Boutique' },
          { id: 'tickets', href: '/out/w_qrstuvwxyz012345', title: 'Billets' },
        ]}
      >
        <Story />
      </WebsiteLinksContext>
    ),
  ],
};
export const Empty: Story = {};
