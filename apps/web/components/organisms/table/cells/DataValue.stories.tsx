import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { DataValue } from './DataValue';

const meta = {
  title: 'Organisms/Table/Cells/DataValue',
  component: DataValue,
  args: { value: 1284 },
  decorators: [
    Story => (
      <div className='w-32 text-app'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof DataValue>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Ready: Story = {};
export const Missing: Story = { args: { value: null } };
export const Loading: Story = { args: { state: { kind: 'loading' } } };
export const Stale: Story = {
  args: { state: { kind: 'stale', updatedAgo: '2 min' } },
};
export const Error: Story = {
  args: { state: { kind: 'error', onRetry: () => undefined } },
};
export const LongText: Story = {
  args: { value: 'Live from the Warehouse, Extended Anniversary Edition' },
};
