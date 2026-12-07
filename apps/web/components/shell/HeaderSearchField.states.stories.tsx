import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { HeaderActionsProvider } from '@/contexts/HeaderActionsContext';
import { HeaderSearchField } from './HeaderSearchField';

/** Rendered states of the top-bar search field. */
const meta = {
  title: 'Shell/HeaderSearchField/States',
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

function withRtl(StoryFn: () => ReactNode) {
  return <div dir='rtl'>{StoryFn()}</div>;
}

/** Long content: the field keeps its fixed width in a narrow header. */
export const LongContentNarrowHeader: Story = {
  decorators: [
    Story => (
      <div className='w-64 overflow-hidden'>
        <Story />
      </div>
    ),
  ],
};

/** Rtl: the glyph and shortcut mirror in a right-to-left header. */
export const RtlHeader: Story = { decorators: [withRtl] };
