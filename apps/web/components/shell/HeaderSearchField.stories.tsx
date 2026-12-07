import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import { HeaderSearchField } from './HeaderSearchField';

const meta = {
  title: 'Shell/HeaderSearchField',
  component: HeaderSearchField,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <HeaderActionsProvider>
        <Story />
      </HeaderActionsProvider>
    ),
  ],
} satisfies Meta<typeof HeaderSearchField>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
