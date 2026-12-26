import {
  Button,
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuTrigger,
} from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Music } from 'lucide-react';
import { fn } from 'storybook/test';
import { ToolbarMenuRow } from './ToolbarMenuPrimitives';

const meta = {
  title: 'Molecules/Menus/ToolbarMenuPrimitives',
  component: DropdownMenuRadioItem,
  parameters: {
    layout: 'centered',
  },
  decorators: [
    Story => (
      // `modal={false}`: a modal Radix menu `hideOthers`-ARIA-hides the
      // story canvas around the portaled content, which fails axe
      // aria-hidden-focus on the focusable trigger. The non-modal menu is
      // visually identical for this catalog demo.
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
    ),
  ],
  args: {
    children: 'Newest first',
    value: 'oldest',
    onSelect: fn(),
  },
} satisfies Meta<typeof DropdownMenuRadioItem>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Unselected: Story = {};

export const Selected: Story = {
  args: {
    value: 'newest',
  },
};

export const Disabled: Story = {
  args: {
    disabled: true,
  },
};

export const WithLeadingIcon: Story = {
  args: {
    children: (
      <>
        <Music aria-hidden='true' />
        <span className='truncate'>Newest first</span>
      </>
    ),
  },
};

export const RowOnly: Story = {
  render: () => (
    // Wrap the bare row in a real menuitem: a `role="menu"` requires a
    // menuitem child (axe aria-required-children), and the row primitive on
    // its own renders only presentational spans.
    <DropdownMenuItem data-menu-row>
      <ToolbarMenuRow
        label='Newest first'
        leadingVisual={<Music className='h-3.5 w-3.5' />}
      />
    </DropdownMenuItem>
  ),
};
