import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { GetCodeForm } from './GetCodeForm';

const meta = {
  title: 'Claim/GetCodeForm',
  component: GetCodeForm,
  parameters: { layout: 'padded' },
  args: { getCodeAction: async () => undefined },
} satisfies Meta<typeof GetCodeForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const Rtl: Story = {
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};
