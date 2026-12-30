import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PlaylistDrafts } from '@/app/app/(shell)/admin/playlists/PlaylistDrafts';

const meta = {
  title: 'Admin/Playlist Drafts',
  component: PlaylistDrafts,
  parameters: { layout: 'fullscreen' },
  args: {
    initial: [
      {
        id: 'sample',
        title: 'After the Last Ferry',
        curator: 'Indigo Vale',
        expiresAt: new Date('2027-02-25T12:00:00Z'),
      },
    ],
    createAction: async data => ({
      id: 'example',
      title: String(data.get('title')),
      curator: String(data.get('curator')),
      expiresAt: new Date('2027-02-26T12:00:00Z'),
    }),
    copyAction: async () => null,
    disableAction: async () => {},
  },
} satisfies Meta<typeof PlaylistDrafts>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Populated: Story = {};
export const Empty: Story = { args: { initial: [] } };
