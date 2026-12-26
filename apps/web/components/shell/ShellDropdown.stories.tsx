import { Button } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Copy, Trash2 } from 'lucide-react';
import { useState } from 'react';
import { fn } from 'storybook/test';
import { ShellDropdown } from './ShellDropdown';

const meta = {
  title: 'Shell/ShellDropdown',
  component: ShellDropdown,
  parameters: {
    layout: 'centered',
  },
  decorators: [
    Story => (
      <div className='bg-base p-8'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ShellDropdown>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  args: {
    trigger: (
      <Button type='button' variant='secondary' size='sm'>
        Actions
      </Button>
    ),
    defaultOpen: true,
    // `modal={false}`: a modal Radix menu `hideOthers`-ARIA-hides the story
    // canvas around the portaled content, which fails axe aria-hidden-focus
    // on the focusable trigger. Non-modal is visually identical for demos.
    modal: false,
    children: (
      <>
        <ShellDropdown.Item label='Copy link' icon={Copy} onSelect={fn()} />
        <ShellDropdown.Separator />
        <ShellDropdown.Item
          label='Delete'
          icon={Trash2}
          tone='danger'
          onSelect={fn()}
        />
      </>
    ),
  },
};

export const Searchable: Story = {
  args: {
    trigger: (
      <Button type='button' variant='secondary' size='sm'>
        Choose a platform
      </Button>
    ),
    defaultOpen: true,
    modal: false,
    searchable: true,
    searchPlaceholder: 'Search platforms…',
    children: (
      <>
        <ShellDropdown.Item label='Spotify' onSelect={fn()} />
        <ShellDropdown.Item label='Apple Music' onSelect={fn()} />
        <ShellDropdown.Item label='YouTube Music' onSelect={fn()} />
      </>
    ),
  },
};

function RadioGroupDemo() {
  const [value, setValue] = useState('newest');
  return (
    <ShellDropdown
      trigger={
        <Button type='button' variant='secondary' size='sm'>
          Sort
        </Button>
      }
      defaultOpen
      modal={false}
    >
      <ShellDropdown.RadioGroup value={value} onValueChange={setValue}>
        <ShellDropdown.RadioItem value='newest' label='Newest first' />
        <ShellDropdown.RadioItem value='oldest' label='Oldest first' />
      </ShellDropdown.RadioGroup>
    </ShellDropdown>
  );
}

export const WithRadioGroup: Story = {
  args: {
    trigger: (
      <Button type='button' variant='secondary' size='sm'>
        Sort
      </Button>
    ),
    children: null,
  },
  render: () => <RadioGroupDemo />,
};

export const AudienceCounts: Story = {
  args: {
    trigger: (
      <Button type='button' variant='secondary' size='sm'>
        Identified
      </Button>
    ),
    defaultOpen: true,
    modal: false,
    children: (
      <>
        <ShellDropdown.Label>Identity</ShellDropdown.Label>
        <ShellDropdown.RadioGroup value='identified' onValueChange={fn()}>
          <ShellDropdown.RadioItem value='all' label='All People (1,204)' />
          <ShellDropdown.RadioItem
            value='identified'
            label='Identified (312)'
          />
          <ShellDropdown.RadioItem value='anonymous' label='Anonymous (892)' />
        </ShellDropdown.RadioGroup>
      </>
    ),
  },
};
