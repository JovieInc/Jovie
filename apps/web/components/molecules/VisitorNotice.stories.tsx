import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { APP_ROUTES } from '@/constants/routes';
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
    if (!blocker) throw new Error('Expected a private profile');
    return <VisitorNotice blocker={blocker} />;
  },
};

export const LongContent: Story = {
  render: () => (
    <div className='w-40'>
      <VisitorNotice
        blocker={{
          message: 'Profile private. Contact support to publish.',
          href: APP_ROUTES.SUPPORT,
        }}
      />
    </div>
  ),
};

export const Rtl: Story = {
  render: () => (
    <div dir='rtl' lang='ar' className='w-40'>
      <VisitorNotice
        blocker={{
          message: 'ملفك الشخصي خاص. تحقّق من طلبك.',
          href: CLAIM_STATUS_HREF,
        }}
      />
    </div>
  ),
};
