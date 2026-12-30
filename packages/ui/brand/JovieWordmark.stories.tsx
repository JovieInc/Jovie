import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { JovieWordmark } from './JovieWordmark';

const meta: Meta<typeof JovieWordmark> = {
  title: 'UI/Brand/JovieWordmark',
  component: JovieWordmark,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
  args: { height: 32, collapsed: false, state: 'idle' },
};
export default meta;
type Story = StoryObj<typeof meta>;

export const Open: Story = {};

export const Collapsed: Story = {
  args: { collapsed: true },
};

export const CollapsedLoading: Story = {
  args: { collapsed: true, state: 'loading' },
};

export const TextMaster: Story = {
  args: { height: 16 },
};

/** The name reads left to right in every language; only its box mirrors. */
export const RtlHeader: Story = {
  args: { height: 16 },
  render: args => (
    <div dir='rtl' className='flex w-80 items-center justify-between'>
      <JovieWordmark {...args} />
      <JovieWordmark {...args} collapsed />
    </div>
  ),
};
