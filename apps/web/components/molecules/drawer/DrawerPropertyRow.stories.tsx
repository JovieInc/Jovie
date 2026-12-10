import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { DrawerPropertyRow } from './DrawerPropertyRow';

const meta = {
  title: 'Molecules/Drawer/DrawerPropertyRow',
  component: DrawerPropertyRow,
  parameters: {
    layout: 'centered',
  },
  decorators: [
    Story => <div className='w-full max-w-md bg-surface-0 p-3'>{Story()}</div>,
  ],
  args: {
    label: 'Release status',
    value: 'Ready for review',
  },
} satisfies Meta<typeof DrawerPropertyRow>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ReadOnly: Story = {};

export const Interactive: Story = {
  args: {
    interactive: true,
    onClick: fn(),
    label: 'Open release',
    value: 'Summer EP',
  },
  play: async ({ canvasElement, args }) => {
    const property = within(canvasElement).getByRole('button', {
      name: 'Open release Summer EP',
    });
    await userEvent.click(property);
    await expect(args.onClick).toHaveBeenCalled();
  },
};

export const Compact: Story = {
  args: {
    size: 'sm',
    align: 'start',
    labelWidth: 120,
    label: 'Description',
    value: 'A short release summary.',
  },
};

/** A property with no value yet keeps its row and shows a quiet dash. */
export const EmptyValue: Story = {
  args: {
    label: 'Hometown',
    value: <span className='text-tertiary-token'>—</span>,
  },
  render: args => (
    <>
      <DrawerPropertyRow {...args} />
      <DrawerPropertyRow label='Links' value={null} />
    </>
  ),
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.getByText('—')).toBeVisible();
    await expect(canvas.queryByText('Links')).not.toBeInTheDocument();
  },
};

/** A partially filled property: label plus a fallback value. */
export const PartialConnected: Story = {
  args: {
    label: 'Spotify',
    value: 'Connected',
  },
};

/** Long values truncate on the shared value column instead of wrapping. */
export const LongContentTruncated: Story = {
  args: {
    label: 'Location',
    value: 'Llanfairpwllgwyngyll, Isle of Anglesey, Wales, United Kingdom',
    valueClassName: 'truncate',
  },
  decorators: [
    Story => (
      <div className='w-64'>
        <Story />
      </div>
    ),
  ],
};

export const RtlProperty: Story = {
  args: {
    label: 'الموقع',
    value: 'بيروت، لبنان، مع اسم مدينة طويل جدا للاختبار',
    valueClassName: 'truncate',
  },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar' className='w-64'>
        <Story />
      </div>
    ),
  ],
};
