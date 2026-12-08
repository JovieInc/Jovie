import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { Bold, Share2 } from 'lucide-react';
import { Button } from './button';
import { TooltipShortcut } from './tooltip-shortcut';

const meta: Meta<typeof TooltipShortcut> = {
  title: 'UI/Atoms/TooltipShortcut',
  component: TooltipShortcut,
  parameters: { layout: 'centered' },
  tags: ['autodocs'],
};
export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  render: () => (
    <TooltipShortcut label='Open command palette' defaultOpen>
      <Button variant='ghost'>Command</Button>
    </TooltipShortcut>
  ),
};

export const RichExplanation: Story = {
  render: () => (
    <TooltipShortcut
      label='Exports every visible row using the active filters.'
      contentVariant='rich'
      defaultOpen
      side='bottom'
    >
      <Button variant='secondary'>Export</Button>
    </TooltipShortcut>
  ),
};

export const PartialWithoutShortcut: Story = {
  render: () => (
    <TooltipShortcut label='Bold' defaultOpen>
      <Button variant='ghost' size='icon' aria-label='Bold'>
        <Bold className='size-4' aria-hidden='true' />
      </Button>
    </TooltipShortcut>
  ),
  parameters: {
    docs: {
      description: {
        story:
          'Label-only tooltip with no shortcut keycap (canonical contract).',
      },
    },
  },
};

export const LongContent: Story = {
  render: () => (
    <TooltipShortcut
      label='Share the public profile link with your fans, collaborators and label team'
      contentVariant='rich'
      defaultOpen
      side='bottom'
    >
      <Button variant='secondary'>Share</Button>
    </TooltipShortcut>
  ),
};

export const Rtl: Story = {
  render: () => (
    <div dir='rtl'>
      <TooltipShortcut
        label='مشاركة رابط الملف الشخصي العام مع المعجبين'
        contentVariant='rich'
        defaultOpen
        side='bottom'
      >
        <Button variant='secondary' size='icon' aria-label='مشاركة'>
          <Share2 className='size-4' aria-hidden='true' />
        </Button>
      </TooltipShortcut>
    </div>
  ),
};
