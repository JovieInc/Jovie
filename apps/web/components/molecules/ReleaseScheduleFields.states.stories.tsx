import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ReactNode, useState } from 'react';
import { fn } from 'storybook/test';
import { ReleaseScheduleFields } from './ReleaseScheduleFields';

function withRtlCard(Story: () => ReactNode) {
  return (
    <div
      dir='rtl'
      lang='ar'
      className='w-full max-w-sm rounded-2xl border border-subtle bg-surface-1 p-6'
    >
      <Story />
    </div>
  );
}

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
  title: 'Molecules/ReleaseScheduleFields States',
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
} satisfies Meta<typeof ReleaseScheduleFields>;

export default meta;
type Story = StoryObj<typeof meta>;

/** RTL: the release and reveal date fields in a right-to-left form. */
export const RtlForm: Story = {
  decorators: [withRtlCard],
  render: () => <ScheduledFields />,
};
