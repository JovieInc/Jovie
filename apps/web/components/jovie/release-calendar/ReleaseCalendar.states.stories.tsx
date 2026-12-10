import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { useMemo, useState } from 'react';
import { fn } from 'storybook/test';
import {
  DEMO_MOMENTS,
  type DemoMoment,
  generateDemoPlan,
} from '@/lib/release-planning/demo-plan';
import { ReleaseCalendar } from './ReleaseCalendar';

/**
 * Rendered states of the release calendar. The default stories live in
 * ReleaseCalendar.stories.tsx. Chat and the release calendar are founder
 * locked against a visual redesign: every state keeps the shipped grid, only
 * the plan it receives changes.
 */
const CalendarFrame: Decorator = function CalendarFrame(Story) {
  return (
    <div className='min-h-96 bg-surface-page p-3 sm:p-4'>
      <Story />
    </div>
  );
};

const RtlFrame: Decorator = function RtlFrame(Story) {
  return (
    <div dir='rtl' lang='ar' className='min-h-96 bg-surface-page p-3 sm:p-4'>
      <Story />
    </div>
  );
};

const meta = {
  title: 'Features/Releases/ReleaseCalendar/States',
  component: ReleaseCalendar,
  parameters: { layout: 'fullscreen' },
  args: {
    plan: generateDemoPlan(),
    onPlanChange: fn(),
    onMomentClick: fn(),
  },
  decorators: [CalendarFrame],
} satisfies Meta<typeof ReleaseCalendar>;

export default meta;
type Story = StoryObj<typeof meta>;

/** An empty plan: the weeks render with their tour dates and no moments. */
export const EmptyPlan: Story = {
  args: { plan: [] },
};

/** Long moment titles and long tour city names inside the same grid. */
export const LongContentTitles: Story = {
  render: () => {
    function LongContentCalendar() {
      const [plan, setPlan] = useState<DemoMoment[]>(() =>
        generateDemoPlan().map((moment, index) => ({
          ...moment,
          title:
            index % 2 === 0
              ? 'The Deep End (After-Hours Extended Club Mix) [Remastered]'
              : moment.title,
        }))
      );
      return (
        <ReleaseCalendar
          plan={plan}
          onPlanChange={setPlan}
          onMomentClick={fn()}
        />
      );
    }
    return <LongContentCalendar />;
  },
};

/** Permission: a read-only plan renders the same grid with no editor affordances. */
export const PermissionReadOnly: Story = {
  render: () => {
    function ReadOnlyCalendar() {
      const plan = useMemo(() => generateDemoPlan(), []);
      return (
        <ReleaseCalendar plan={plan} onPlanChange={fn()} onMomentClick={fn()} />
      );
    }
    return <ReadOnlyCalendar />;
  },
};

/** Right-to-left layout mirrors the week columns. */
export const RtlOverflow: Story = {
  args: { plan: DEMO_MOMENTS as DemoMoment[] },
  decorators: [RtlFrame],
};
