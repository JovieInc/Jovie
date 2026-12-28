import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { BioEditor } from './BioEditor';

const meta = {
  title: 'Features/Dashboard/Organisms/ProfileContactSidebar/BioEditor',
  component: BioEditor,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='w-80'>
        <Story />
      </div>
    ),
  ],
  args: {
    initial: 'We make songs for late trains.',
    onSave: () => undefined,
    onClose: () => undefined,
  },
} satisfies Meta<typeof BioEditor>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Written: Story = {};

export const Empty: Story = { args: { initial: '' } };

/** The longest bio the field keeps: 512 characters, over several lines. */
export const LongContent: Story = {
  args: {
    initial: 'We write songs in a borrowed studio above a ferry terminal. '
      .repeat(9)
      .slice(0, 512),
  },
};

/** Right-to-left text wraps inside the field. */
export const RtlOverflow: Story = {
  args: {
    initial: 'نكتب الأغاني في استوديو صغير فوق محطة العبارات. '.repeat(5),
  },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
};
