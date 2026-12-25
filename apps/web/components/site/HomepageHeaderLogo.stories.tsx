import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomepageHeaderLogo } from './HomepageHeaderLogo';
import './MarketingHeader.css';

const meta = {
  title: 'Site/HomepageHeaderLogo',
  component: HomepageHeaderLogo,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof HomepageHeaderLogo>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** The Latin name in a right-to-left Arabic header. */
export const RtlArabicHeader: Story = {
  render: () => (
    <header
      dir='rtl'
      lang='ar'
      className='flex w-80 items-center justify-between gap-4 rounded-lg border border-subtle bg-surface-1 px-4 py-3'
    >
      <HomepageHeaderLogo />
      <span className='text-sm text-secondary-token'>الصفحة الرئيسية</span>
    </header>
  ),
};
