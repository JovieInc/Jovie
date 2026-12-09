import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { SocialIconRowMark } from './SocialIconRowMark';

const meta = {
  title: 'Atoms/SocialIconRowMark',
  component: SocialIconRowMark,
  parameters: {
    layout: 'centered',
  },
  args: {
    platform: 'venmo',
  },
} satisfies Meta<typeof SocialIconRowMark>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Venmo: Story = {};
