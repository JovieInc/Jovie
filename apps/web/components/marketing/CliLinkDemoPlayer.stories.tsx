import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { CliLinkDemoPlayer } from './CliLinkDemoPlayer';

const meta = {
  title: 'Marketing/Components/CliLinkDemoPlayer',
  component: CliLinkDemoPlayer,
  parameters: { layout: 'padded' },
} satisfies Meta<typeof CliLinkDemoPlayer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
