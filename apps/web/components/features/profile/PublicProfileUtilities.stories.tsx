import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PublicProfileFixture } from './PublicProfileFixture';
import { PublicProfileUtilities } from './PublicProfileUtilities';

const longName = 'The Extraordinary Midnight Radio Orchestra';
const rtlName = 'أوركسترا راديو منتصف الليل';

const meta = {
  title: 'Profile/PublicProfileUtilities',
  component: PublicProfileUtilities,
  parameters: { layout: 'fullscreen' },
  args: {
    handle: 'unfazed',
    artistName: 'Unfazed',
    utilities: 'phone-and-ask',
    children: <PublicProfileFixture />,
  },
} satisfies Meta<typeof PublicProfileUtilities>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WithAsk: Story = {};

export const LongContent: Story = {
  args: {
    artistName: longName,
    children: <PublicProfileFixture displayName={longName} />,
  },
};

export const RtlOverflow: Story = {
  args: {
    artistName: rtlName,
    children: <PublicProfileFixture displayName={rtlName} />,
  },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
};
