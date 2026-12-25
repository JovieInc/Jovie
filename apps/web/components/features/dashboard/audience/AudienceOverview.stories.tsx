import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ReactNode, useState } from 'react';
import { DashboardStoryProviders } from '@/.storybook/dashboard-fixtures';
import { useRightPanel } from '@/contexts/RightPanelContext';
import { DashboardAudienceWorkspace } from '../organisms/DashboardAudienceWorkspace';
import type { AudienceView } from '../organisms/dashboard-audience-table';
import { AudienceOverview } from './AudienceOverview';
import {
  makeAudienceOverview,
  makeAudiencePerson,
} from './AudienceOverview.fixtures';

function Workspace({
  people,
  counts,
  baseline,
}: ReturnType<typeof makeAudienceOverview>) {
  const [view, setView] = useState<AudienceView>('identified');
  const [direction, setDirection] = useState<'asc' | 'desc'>('desc');
  const panel = useRightPanel();
  const total = counts[view];
  const rows = Array.from({ length: Math.min(50, total) }, (_, i) => {
    const row = people[i] ?? makeAudiencePerson(i);
    if (view === 'anonymous' || (view === 'all' && i >= counts.identified))
      return { ...row, type: 'anonymous' as const, displayName: null };
    return row;
  });
  if (direction === 'asc') rows.reverse();
  const overview = makeAudienceOverview(
    total,
    0,
    Math.min(total, counts.identified - baseline)
  );
  return (
    <>
      <DashboardAudienceWorkspace
        mode='members'
        overview={{ ...overview, counts }}
        view={view}
        rows={rows}
        total={total}
        sort='lastSeen'
        direction={direction}
        onSortChange={() => setDirection(direction === 'asc' ? 'desc' : 'asc')}
        onViewChange={setView}
        onFiltersChange={() => undefined}
        subscriberCount={counts.identified}
        filters={{ segments: [] }}
        analyticsMode='static'
      />
      {panel}
    </>
  );
}

const meta = {
  title: 'Features/Dashboard/Audience/AudienceOverview',
  component: Workspace,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story: () => ReactNode) => (
      <div className='flex h-screen bg-base'>
        <div className='flex min-h-0 min-w-0 flex-1'>
          <DashboardStoryProviders>
            <Story />
          </DashboardStoryProviders>
        </div>
      </div>
    ),
  ],
} satisfies Meta<typeof Workspace>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Nobody has left a name yet: one sentence and one button, never anonymous rows. */
export const Empty: Story = { args: makeAudienceOverview(0, 312, 0) };

/** Nobody at all: no visitors, no people. */
export const NoVisitors: Story = { args: makeAudienceOverview(0, 0, 0) };

/** The first person. */
export const OnePerson: Story = { args: makeAudienceOverview(1, 48, 1) };

/** Twenty people, every row filled. */
export const Growth: Story = {
  args: makeAudienceOverview(1204, 312, 86),
  render: args => (
    <div className='w-full'>
      <AudienceOverview {...args} />
    </div>
  ),
};

export const TwentyPeople: Story = { args: makeAudienceOverview(20, 312, 9) };

/** 5,000 people: the number, the sentence and the chart scale; the first page has fifty rows. */
export const FiveThousandPeople: Story = {
  args: makeAudienceOverview(5_000, 18_420, 412),
};

/** Right-to-left: named people inside an RTL document. */
export const RtlDocument: Story = {
  args: {
    ...makeAudienceOverview(3, 12, 2),
    people: makeAudienceOverview(3, 12, 2).people.map((person, index) => ({
      ...person,
      displayName: ['ليلى حداد', 'نور الهدى', 'يوسف سالم'][index] ?? null,
      geoCity: 'عمّان',
    })),
  },
  render: args => (
    <div dir='rtl' className='flex h-screen w-full bg-base'>
      <Workspace {...args} />
    </div>
  ),
};

/** Long names and places truncate on one line. */
export const LongContent: Story = {
  args: {
    ...makeAudienceOverview(3, 12, 2),
    people: makeAudienceOverview(3, 12, 2).people.map(person => ({
      ...person,
      displayName: `${person.displayName} Montgomery-Abernathy-Villanueva`,
      geoCity: 'Llanfairpwllgwyngyllgogerychwyrndrobwllllantysiliogogogoch',
    })),
  },
};
