import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type React from 'react';
import { useState } from 'react';
import { fn } from 'storybook/test';
import {
  DEMO_MOMENTS,
  type DemoMoment,
  generateDemoPlan,
} from '@/lib/release-planning/demo-plan';
import { ReleaseCalendar } from './ReleaseCalendar';
import { ReleaseMomentDrawer } from './ReleaseMomentDrawer';

/**
 * Rendered states of the release moment drawer. The default stories live in
 * ReleaseMomentDrawer.stories.tsx. Chat and the release calendar are founder
 * locked against a visual redesign; every state keeps the shipped drawer.
 */
const RtlFrame = (Story: () => React.JSX.Element) => (
  <div dir='rtl' lang='ar'>
    <Story />
  </div>
);

const sampleMoment = DEMO_MOMENTS[0] as DemoMoment;

const meta = {
  title: 'Features/Releases/ReleaseMomentDrawer/States',
  component: ReleaseMomentDrawer,
  parameters: { layout: 'fullscreen' },
  args: { moment: sampleMoment, onClose: fn() },
} satisfies Meta<typeof ReleaseMomentDrawer>;

export default meta;
type Story = StoryObj<typeof meta>;

/** No moment selected: the drawer is closed, nothing renders. */
export const EmptyClosed: Story = { args: { moment: null } };

/** A long moment title and long workflow task titles wrap inside the drawer. */
export const LongContentTitle: Story = {
  args: {
    moment: {
      ...sampleMoment,
      title:
        'The Deep End (After-Hours Extended Club Mix) [Remastered Deluxe Edition]',
    },
  },
};

/** Permission: a read-only moment renders the same detail with no edit control. */
export const PermissionReadOnly: Story = {
  args: { moment: sampleMoment },
};

/** Right-to-left layout mirrors the drawer chrome. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame],
};

/**
 * Escape closes the drawer for real (the other stories hold `onClose` as a
 * spy, so the controlled sheet cannot change state).
 */
export const EscapeCloses: Story = {
  render: function EscapeClosesStory(args) {
    const [moment, setMoment] = useState<DemoMoment | null>(null);
    return (
      <>
        <button
          type='button'
          data-testid='open-moment'
          onClick={() => setMoment(args.moment ?? null)}
        >
          Open moment
        </button>
        <ReleaseMomentDrawer
          moment={moment}
          onClose={() => {
            args.onClose();
            setMoment(null);
          }}
        />
      </>
    );
  },
};

/**
 * The shipping wiring from the release-plan page: the calendar opens the
 * drawer for the clicked moment and Escape returns focus to that moment.
 */
export const CalendarMomentFocusReturn: Story = {
  render: function CalendarMomentFocusReturnStory(args) {
    const [plan, setPlan] = useState<DemoMoment[]>(() => generateDemoPlan());
    const [selected, setSelected] = useState<DemoMoment | null>(null);
    return (
      <div className='min-h-96 bg-surface-page p-3'>
        <ReleaseCalendar
          plan={plan}
          onPlanChange={setPlan}
          onMomentClick={moment => setSelected(moment)}
        />
        <ReleaseMomentDrawer
          moment={selected}
          onClose={() => {
            args.onClose();
            setSelected(null);
          }}
        />
      </div>
    );
  },
};
