import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { useState } from 'react';
import { fn } from 'storybook/test';
import { ReleaseScheduleFields } from './ReleaseScheduleFields';

function ScheduledFields() {
  const [releaseDate, setReleaseDate] = useState('2031-03-14');
  const [revealDate, setRevealDate] = useState('2031-02-28');
  return (
    <ReleaseScheduleFields
      releaseDate={releaseDate}
      revealDate={revealDate}
      onReleaseDateChange={setReleaseDate}
      onRevealDateChange={setRevealDate}
    />
  );
}

const meta = {
  title: 'Molecules/ReleaseScheduleFields',
  component: ReleaseScheduleFields,
  parameters: {
    layout: 'centered',
  },
  args: {
    releaseDate: '2031-03-14',
    revealDate: '2031-02-28',
    onReleaseDateChange: fn(),
    onRevealDateChange: fn(),
  },
  decorators: [
    Story => (
      <div className='w-full max-w-sm rounded-2xl border border-subtle bg-surface-1 p-6'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof ReleaseScheduleFields>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A future release: both the release date and the reveal date show. */
export const Scheduled: Story = {
  render: () => <ScheduledFields />,
};

/** No release date yet: the reveal date stays hidden. */
export const Empty: Story = {
  args: { releaseDate: '', revealDate: '' },
};
