import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { TokenCopyButton } from './TokenCopyButton';

const meta = {
  title: 'Admin/Investors/TokenCopyButton',
  component: TokenCopyButton,
  parameters: {
    layout: 'centered',
  },
  args: {
    token: 'storybook-fixture-token-not-a-secret-00000000',
  },
} satisfies Meta<typeof TokenCopyButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Masked: Story = {};
