import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { SolutionsRecordBody } from '@/app/(marketing)/solutions/[audience]/sections';
import { solutionsArtistsPage } from '@/content/pages/solutions/artists';

const meta = {
  title: 'Marketing/Artist Profile/ArtistSolutionsPage',
  component: SolutionsRecordBody,
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'The whole /solutions/artists page, built from its page record. It renders the same sections as /artist-profiles.',
      },
    },
  },
  args: { record: solutionsArtistsPage },
} satisfies Meta<typeof SolutionsRecordBody>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Page: Story = {};
