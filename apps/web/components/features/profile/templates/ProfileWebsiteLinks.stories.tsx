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

function namedLinks(titles: string[], dir: 'ltr' | 'rtl' = 'ltr'): Story {
  const links = titles.map((title, index) => ({
    id: title,
    href: index ? '/out/w_qrstuvwxyz012345' : '/out/w_abcdefghijklmnop',
    title,
  }));
  return {
    decorators: [
      Story => (
        <div dir={dir}>
          <WebsiteLinksContext value={links}>
            <Story />
          </WebsiteLinksContext>
        </div>
      ),
    ],
  };
}
export const Default: Story = namedLinks(['Boutique', 'Billets']);
export const Empty: Story = {};
export const LongContent: Story = namedLinks(['Boutique'.repeat(10)]);
export const Rtl: Story = namedLinks(['تذاكر الحفل في مونتريال'], 'rtl');
