import '@/app/globals.css';
import '@/styles/system-b-app.css';
import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomeBriefView } from './HomeBrief';
import {
  HOME_WEEK_ANALYTICS,
  HOME_WORK_ITEMS,
  LATEST_RELEASE_LEAD,
  LONG_TITLE_RELEASE_LEAD,
  NO_RELEASE_LEAD,
  UNFINISHED_SETUP,
  UNKNOWN_RELEASE_LEAD,
  UPCOMING_RELEASE_LEAD,
} from './home-brief.fixtures';

/** Rendered states of the Home lead (JOV-17956). */
const meta = {
  title: 'Dashboard/Opportunity Inbox/Home Brief',
  component: HomeBriefView,
  parameters: {
    layout: 'fullscreen',
    jovie: {
      uncoveredProps: {
        profileId:
          'HomeBrief only forwards profileId to its work-feed query; the states render HomeBriefView with the query results directly.',
      },
    },
  },
  args: { releaseLead: UPCOMING_RELEASE_LEAD },
} satisfies Meta<typeof HomeBriefView>;

export default meta;
type Story = StoryObj<typeof meta>;

const withShell: Decorator = function WithShell(Story) {
  return (
    <div className='min-h-screen bg-(--app-shell-content-surface) px-4 py-8'>
      <div className='mx-auto max-w-(--system-b-opportunity-inbox-max-width)'>
        <Story />
      </div>
    </div>
  );
};

/** Working artist: next release, Jovie's work and this week's numbers. */
export const WorkingArtist: Story = {
  decorators: [withShell],
  args: {
    releaseLead: UPCOMING_RELEASE_LEAD,
    workItems: HOME_WORK_ITEMS,
    analytics: HOME_WEEK_ANALYTICS,
  },
};

/** New artist after import: newest release, nothing scheduled yet. */
export const NewArtist: Story = {
  decorators: [withShell],
  args: { releaseLead: LATEST_RELEASE_LEAD, setup: UNFINISHED_SETUP },
};

/** Loading: the lead is server-read; lists stay out until their data lands. */
export const LoadingLists: Story = {
  decorators: [withShell],
  args: { releaseLead: UPCOMING_RELEASE_LEAD },
};

/** Partial: Jovie's work loaded, weekly numbers not measured yet. */
export const PartialNoWeekNumbers: Story = {
  decorators: [withShell],
  args: { releaseLead: UPCOMING_RELEASE_LEAD, workItems: HOME_WORK_ITEMS },
};

/** Empty: no releases at all, one line and one action. */
export const EmptyNoReleases: Story = {
  decorators: [withShell],
  args: { releaseLead: NO_RELEASE_LEAD },
};

/** Release read failed: no false "no releases" claim. */
export const ReleaseReadFailed: Story = {
  decorators: [withShell],
  args: { releaseLead: UNKNOWN_RELEASE_LEAD, workItems: HOME_WORK_ITEMS },
};

const withRtlShell: Decorator = function WithRtlShell(Story) {
  return (
    <div
      dir='rtl'
      lang='ar'
      className='min-h-screen bg-(--app-shell-content-surface) px-4 py-8'
    >
      <div className='mx-auto max-w-(--system-b-opportunity-inbox-max-width)'>
        <Story />
      </div>
    </div>
  );
};

/** Right-to-left overflow: long names in an Arabic document. */
export const RtlOverflowLongNames: Story = {
  decorators: [withRtlShell],
  args: {
    releaseLead: LONG_TITLE_RELEASE_LEAD,
    workItems: HOME_WORK_ITEMS,
    analytics: HOME_WEEK_ANALYTICS,
  },
};

/** Long names truncate and clamp inside the column. */
export const LongNames: Story = {
  decorators: [withShell],
  args: {
    releaseLead: LONG_TITLE_RELEASE_LEAD,
    workItems: HOME_WORK_ITEMS,
    analytics: HOME_WEEK_ANALYTICS,
  },
};
