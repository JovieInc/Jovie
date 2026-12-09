import { Button } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Copy, Search, Trash2 } from 'lucide-react';
import { fn, userEvent, within } from 'storybook/test';
import { ShellDropdown } from './ShellDropdown';

/** State coverage for the shell dropdown; Default lives in ShellDropdown.stories.tsx. */
const meta = {
  title: 'Shell/ShellDropdown States',
  component: ShellDropdown,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='bg-base p-8'>
        <Story />
      </div>
    ),
  ],
  args: {
    trigger: (
      <Button type='button' variant='secondary' size='sm'>
        Platforms
      </Button>
    ),
    defaultOpen: true,
    modal: false,
  },
} satisfies Meta<typeof ShellDropdown>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: the searchable filter has no matching rows and says so. */
export const EmptyFilterNoMatches: Story = {
  args: {
    searchable: true,
    searchPlaceholder: 'Search platforms…',
    children: (
      <>
        <ShellDropdown.Item label='Spotify' onSelect={fn()} />
        <ShellDropdown.Item label='Apple Music' onSelect={fn()} />
      </>
    ),
  },
  play: async ({ canvasElement }) => {
    const input = await within(canvasElement).findByRole('textbox', {
      name: 'Filter Dropdown Items',
    });
    await userEvent.type(input, 'zzzz');
  },
};

/** Partial: rows without icons, descriptions or shortcuts. */
export const PartialPlainRows: Story = {
  args: {
    children: (
      <>
        <ShellDropdown.Item label='Copy link' onSelect={fn()} />
        <ShellDropdown.Separator />
        <ShellDropdown.Item label='Delete' tone='danger' onSelect={fn()} />
      </>
    ),
  },
};

/** LongContent: labels and descriptions longer than the dropdown width. */
export const LongContentLabels: Story = {
  args: {
    width: 280,
    children: (
      <>
        <ShellDropdown.Item
          label='Midnight Drive Through the Neon City (Extended Club Mix)'
          description='The Long Weekend Collective and the Northern Lights Choir · Spotify · Apple Music · YouTube Music'
          icon={Copy}
          onSelect={fn()}
        />
        <ShellDropdown.Item
          label='Delete this release from every connected platform and schedule'
          icon={Trash2}
          tone='danger'
          onSelect={fn()}
        />
      </>
    ),
  },
};

/** RtlOverflow: the dropdown inside a right-to-left toolbar. */
export const RtlArabicFrame: Story = {
  args: {
    children: (
      <>
        <ShellDropdown.Item label='Copy link' icon={Copy} onSelect={fn()} />
      </>
    ),
  },
  render: args => (
    <div dir='rtl' lang='ar'>
      <ShellDropdown {...args} />
    </div>
  ),
};

/** Searchable: the filter row above a full menu, as mounted by callers. */
export const SearchableFilter: Story = {
  args: {
    searchable: true,
    searchPlaceholder: 'Search platforms…',
    children: (
      <>
        <ShellDropdown.Item label='Spotify' icon={Search} onSelect={fn()} />
      </>
    ),
  },
};
