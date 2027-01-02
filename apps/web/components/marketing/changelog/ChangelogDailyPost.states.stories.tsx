import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type { CustomerChangelogEntry } from '@/lib/customer-changelog';
import { ChangelogDailyPost } from './ChangelogDailyPost';
import '@/app/(marketing)/changelog/changelog-day-row.css';
import '@/app/(marketing)/changelog/changelog-editorial.css';

const LEAD: CustomerChangelogEntry = {
  id: 'customer-update:release-previews',
  aliases: [],
  title: 'Play release previews right on a profile',
  slug: 'play-release-previews',
  date: '2026-11-03',
  summary: 'Fans can hear a release without leaving the page.',
  category: 'new',
  audience: 'artists',
  capabilities: [],
  surfaces: [],
  availability: 'ga',
  media: null,
  technicalVersion: '2026-11-03',
  explanation: 'Fans can hear a release without leaving the page.',
  supporting: ['Previews start from the release card.'],
  action: null,
  technical: [],
  prominence: 'featured',
};

const SMALL_FIX: CustomerChangelogEntry = {
  ...LEAD,
  id: 'customer-update:fix-1',
  slug: 'fix-1',
  title: 'Send stays visible with larger text',
  explanation: 'The composer keeps its actions in view at every text size.',
  supporting: [],
  category: 'fixed',
};

const meta = {
  title: 'Marketing/Fixtures/ChangelogDailyPost States',
  component: ChangelogDailyPost,
  parameters: { layout: 'fullscreen' },
  decorators: [
    Story => (
      <section className='min-h-screen bg-page px-6 text-primary-token'>
        <Story />
      </section>
    ),
  ],
} satisfies Meta<typeof ChangelogDailyPost>;

export default meta;
type Story = StoryObj<typeof meta>;

export const OneUpdate: Story = { args: { entries: [LEAD] } };

export const LatestDay: Story = {
  args: {
    entries: [LEAD, SMALL_FIX],
    older: { version: '2026-11-01', title: 'Your place is kept' },
  },
};

export const LongContent: Story = {
  args: {
    entries: [
      {
        ...LEAD,
        title:
          'Release previews, countdowns and show dates now stay in place while a slow connection loads the rest of the profile',
        explanation:
          'A visitor on a slow connection sees the parts that matter first, and nothing they are reading moves when the pictures, dates and buttons under it arrive.',
      },
      SMALL_FIX,
    ],
    older: {
      version: '2026-11-01',
      title:
        'Your place is kept when you leave a long list and come back to it',
    },
  },
};
