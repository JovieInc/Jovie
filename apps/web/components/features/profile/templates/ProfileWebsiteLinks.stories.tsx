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
function namedLink(title: string, dir: 'ltr' | 'rtl'): Story {
  return {
    decorators: [
      Story => (
        <div dir={dir}>
          <WebsiteLinksContext
            value={[{ id: 'shop', href: '/out/w_abcdefghijklmnop', title }]}
          >
            <Story />
          </WebsiteLinksContext>
        </div>
      ),
    ],
  };
}
export const LongContent: Story = namedLink('Boutique'.repeat(10), 'ltr');
export const Rtl: Story = namedLink('تذاكر الحفل في مونتريال', 'rtl');
