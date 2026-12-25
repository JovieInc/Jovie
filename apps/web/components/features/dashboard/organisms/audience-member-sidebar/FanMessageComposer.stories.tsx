import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { DEMO_AUDIENCE_MEMBERS } from '@/components/features/demo/mock-release-data';
import { FanMessageComposer } from './FanMessageComposer';

const member = {
  ...DEMO_AUDIENCE_MEMBERS[0],
  displayName: 'Avery Stone',
  email: 'avery@example.com',
  emailVisibleToArtist: true,
  phone: '+12025550123',
  phoneVisibleToArtist: true,
};
const meta = {
  title: 'Features/Dashboard/Audience/FanMessageComposer',
  component: FanMessageComposer,
  args: { member, onClose: fn() },
} satisfies Meta<typeof FanMessageComposer>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Shared: Story = {};
export const EmailOnly: Story = {
  args: { member: { ...member, phone: null, phoneVisibleToArtist: false } },
};
export const LocalNumber: Story = {
  args: {
    member: {
      ...member,
      email: null,
      emailVisibleToArtist: false,
      phone: '2025550123',
    },
  },
};
