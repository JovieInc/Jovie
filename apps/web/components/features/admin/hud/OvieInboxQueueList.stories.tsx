import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { OvieInboxQueueList } from './OvieInboxQueueList';
import {
  OVIE_INBOX_FIXTURE_CASES as cases,
  OVIE_INBOX_FIXTURE_NOW as NOW,
} from './OvieInboxQueueList.fixtures';

const meta = {
  title: 'Features/Admin/Hud/OvieInboxQueueList',
  component: OvieInboxQueueList,
  parameters: { layout: 'fullscreen' },
  args: {
    cases,
    selectedId: cases[0]?.id,
    now: NOW,
    onSelect: () => {},
    onOpen: () => {},
  },
} satisfies Meta<typeof OvieInboxQueueList>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  decorators: [
    Story => (
      <div className='max-w-sm p-4'>
        <Story />
      </div>
    ),
  ],
};
