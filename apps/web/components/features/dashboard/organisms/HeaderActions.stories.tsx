import { Button } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { HeaderActions } from './HeaderActions';

const meta = {
  title: 'Dashboard/Header Actions',
  component: HeaderActions,
  args: {
    children: (
      <>
        <Button size='sm'>Save</Button>
        <Button size='sm' variant='secondary'>
          Export
        </Button>
      </>
    ),
  },
} satisfies Meta<typeof HeaderActions>;
export default meta;
export const Default: StoryObj<typeof meta> = {};

type Story = StoryObj<typeof meta>;

export const Empty: Story = {
  args: { children: null },
  play: async ({ canvasElement }) => {
    await expect(within(canvasElement).queryByRole('button')).toBeNull();
  },
};

export const LongContent: Story = {
  args: {
    children: <Button size='sm'>Export Selected Audience Members</Button>,
  },
};

export const RtlOverflow: Story = {
  decorators: [
    function RtlActions(Story) {
      return (
        <div dir='rtl' className='max-w-xs'>
          <Story />
        </div>
      );
    },
  ],
  args: { children: <Button size='sm'>تصدير الجمهور المحدد</Button> },
};

export const A11yKeyboard: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    canvas.getByRole('button', { name: 'Save' }).focus();
    await userEvent.tab();
    await expect(canvas.getByRole('button', { name: 'Export' })).toHaveFocus();
  },
};
