import '@/styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { ReactNode } from 'react';
import { AudienceOverview } from './AudienceOverview';
import { makeAudienceOverview } from './AudienceOverview.fixtures';

const meta = {
  title: 'Features/Dashboard/Audience/AudienceOverview',
  component: AudienceOverview,
  parameters: { layout: 'fullscreen' },
  decorators: [
    (Story: () => ReactNode) => (
      <div className='flex h-screen bg-base'>
        <div className='min-w-0 flex-1'>
          <Story />
        </div>
      </div>
    ),
  ],
} satisfies Meta<typeof AudienceOverview>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Nobody has left a name yet: one sentence and one button, never anonymous rows. */
export const Empty: Story = { args: makeAudienceOverview(0, 312, 0) };

/** Nobody at all: no visitors, no people. */
export const NoVisitors: Story = { args: makeAudienceOverview(0, 0, 0) };

/** The first person. */
export const OnePerson: Story = { args: makeAudienceOverview(1, 48, 1) };

/** Twenty people, every row filled. */
export const TwentyPeople: Story = { args: makeAudienceOverview(20, 312, 9) };

/** 5,000 people: the number, the sentence and the chart scale; the list stays at twenty. */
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
    <div dir='rtl' className='flex h-screen bg-base'>
      <AudienceOverview {...args} />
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
