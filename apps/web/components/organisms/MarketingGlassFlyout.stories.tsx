import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { MarketingGlassFlyout } from './MarketingGlassFlyout';
import './HeaderNav.css';

const meta: Meta<typeof MarketingGlassFlyout> = {
  title: 'Organisms/MarketingGlassFlyout',
  component: MarketingGlassFlyout,
  parameters: { nextjs: { appDirectory: true } },
  args: {
    open: true,
    pathname: '/pay',
    menu: {
      id: 'product',
      label: 'Product',
      heading: 'Product',
      links: [
        { label: 'Pay', href: '/pay' },
        { label: 'Pricing', href: '/pricing' },
      ],
    },
  },
};
export default meta;
type Story = StoryObj<typeof meta>;
export const Compact: Story = {};
export const Detailed: Story = {
  args: {
    menu: {
      id: 'product',
      label: 'Product',
      heading: 'Product',
      links: [
        { label: 'Pay', href: '/pay', description: 'Accept tips' },
        { label: 'Pricing', href: '/pricing', description: 'Compare plans' },
      ],
    },
  },
};
