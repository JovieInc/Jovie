import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { EditableBio } from './EditableBio';

const meta = {
  title: 'Features/Dashboard/Organisms/ProfileContactSidebar/EditableBio',
  component: EditableBio,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='w-80'>
        <Story />
      </div>
    ),
  ],
  args: { value: 'We make songs for late trains.', onChange: () => undefined },
} satisfies Meta<typeof EditableBio>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Written: Story = {};

/** Never written: the sentence the page shows, built from the songs. */
export const FromSongs: Story = {
  args: {
    value: null,
    suggestion:
      'Low Harbour’s records include Tin Weather, Night Bus Home and the 2026 single Paper Boats with Ada Moss.',
  },
};

export const Empty: Story = { args: { value: '' } };

/** The longest bio the field keeps: 512 characters, over several lines. */
export const LongContent: Story = {
  args: {
    value: 'We write songs in a borrowed studio above a ferry terminal. '
      .repeat(9)
      .slice(0, 512),
  },
};

/** Right-to-left text wraps inside the card. */
export const RtlOverflow: Story = {
  args: { value: 'نكتب الأغاني في استوديو صغير فوق محطة العبارات. '.repeat(5) },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
};
