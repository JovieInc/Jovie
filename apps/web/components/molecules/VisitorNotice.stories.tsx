import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { CLAIM_STATUS_HREF } from '@/lib/claim/claim-status-href';
import { profileVisitorBlocker } from '@/lib/profile/visitor-link';
import { VisitorNotice } from './VisitorNotice';

const meta: Meta<typeof VisitorNotice> = {
  title: 'UI/Molecules/VisitorNotice',
  component: VisitorNotice,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {
  args: {
    blocker: {
      message: 'Profile private. Check your claim.',
      href: CLAIM_STATUS_HREF,
    },
  },
};
export const Private: Story = {
  render: () => {
    const blocker = profileVisitorBlocker({
      id: 'paper',
      handle: 'paper-satellites',
      published: false,
    });
    return blocker ? <VisitorNotice blocker={blocker} /> : null;
  },
};
