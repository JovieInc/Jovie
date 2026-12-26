import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@jovie/ui';
import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { Music } from 'lucide-react';
import { expect, fn, within } from 'storybook/test';
import { ToolbarMenuRow } from './ToolbarMenuPrimitives';

// Non-modal for the same reason as ToolbarMenuPrimitives.stories.tsx: a modal
// Radix menu aria-hides the canvas around the portaled content.
const openMenu: Decorator = function OpenToolbarMenu(Story) {
  return (
    <DropdownMenu defaultOpen modal={false}>
      <DropdownMenuTrigger asChild>
        <Button variant='outline' size='sm'>
          Open
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent className='w-48'>
        <DropdownMenuRadioGroup value='newest'>
          <Story />
        </DropdownMenuRadioGroup>
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

const rtl: Decorator = function RtlFrame(Story) {
  return (
    <div dir='rtl' lang='ar'>
      <DropdownMenuRadioGroup value='newest'>
        <Story />
      </DropdownMenuRadioGroup>
    </div>
  );
};

/** State coverage for the toolbar choice row; selected, disabled and icon rows live in ToolbarMenuPrimitives.stories.tsx. */
const meta = {
  title: 'Molecules/Menus/ToolbarMenuPrimitives States',
  component: DropdownMenuRadioItem,
  parameters: { layout: 'centered' },
  decorators: [openMenu],
  args: { children: 'Newest first', value: 'oldest', onSelect: fn() },
} satisfies Meta<typeof DropdownMenuRadioItem>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Partial: a selected row with a trailing count but no leading icon. */
export const PartialTrailingOnly: Story = {
  args: {
    value: 'newest',
    children: (
      <>
        Newest first <span>12</span>
      </>
    ),
  },
  play: async ({ canvasElement }) => {
    const body = within(canvasElement.ownerDocument.body);
    await expect(
      await body.findByRole('menuitemradio', { name: /Newest first/ })
    ).toHaveAttribute('aria-checked', 'true');
  },
};

/** Long content: a long label truncates without moving the trailing check. */
export const LongContentTruncatedLabel: Story = {
  args: {
    value: 'newest',
    children: (
      <>
        <Music aria-hidden='true' />
        <span className='truncate'>
          Sort by the most recently released single, EP or album across every
          connected artist profile
        </span>
      </>
    ),
  },
};

/** Right-to-left: an Arabic choice row inside an RTL menu. */
export const RtlArabic: Story = {
  args: {
    value: 'newest',
    children: (
      <>
        <Music aria-hidden='true' />
        <span className='truncate'>الأحدث أولاً</span>
      </>
    ),
  },
  decorators: [rtl],
};

export const Empty: Story = {
  render: () => (
    <DropdownMenuItem disabled>
      <ToolbarMenuRow label='No matching options' />
    </DropdownMenuItem>
  ),
};
