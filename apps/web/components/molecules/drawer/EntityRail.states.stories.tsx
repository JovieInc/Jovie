import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { EntityRail } from './EntityRailView';

const RtlFrame: Decorator = function RtlFrame(Story) {
  return (
    <div dir='rtl'>
      <Story />
    </div>
  );
};

const meta = {
  title: 'Molecules/Drawer/EntityRail States',
  component: EntityRail,
  parameters: {
    layout: 'fullscreen',
  },
  args: {
    entityType: 'release',
    isOpen: true,
    onClose: fn(),
    data: null,
  },
} satisfies Meta<typeof EntityRail>;
export default meta;
type Story = StoryObj<typeof meta>;

export const EmptyNothingSelected: Story = {};
export const ErrorLoading: Story = { args: { state: { retry: fn() } } };
export const PartialHeaderOnly: Story = {
  args: { data: { identity: { title: 'Night Ferry' } } },
};
export const LongContentRelease: Story = {
  args: {
    data: {
      identity: { title: 'Night Ferry '.repeat(20), who: 'Ivo Lindqvist' },
      tabs: [
        {
          id: 'details',
          label: 'Details',
          sections: [
            {
              kind: 'properties',
              items: [{ label: 'Credits', value: 'Ivo Lindqvist '.repeat(12) }],
            },
          ],
        },
      ],
    },
  },
};
export const RtlArabicRelease: Story = {
  args: { data: { identity: { title: 'رحلة ليلية', who: 'ألبوم مستقل' } } },
  decorators: [RtlFrame],
};
