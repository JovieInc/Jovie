import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { CliCopyCommandButton } from './CliCopyCommandButton';
import { CLI_LINK_COMMAND } from './CliLandingPage';

const meta = {
  title: 'Marketing/Components/CliCopyCommandButton',
  component: CliCopyCommandButton,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof CliCopyCommandButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: { command: CLI_LINK_COMMAND },
};
