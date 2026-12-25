import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ArtistNotificationsEmailFrame } from './ArtistNotificationsEmailFrame';

const meta = {
  title: 'Marketing/Artist Notifications/ArtistNotificationsEmailFrame',
  component: ArtistNotificationsEmailFrame,
  args: {
    html: '<p>Night Ferry is out now.</p>',
    label: 'The email subscribers get: Night Ferry is out now.',
  },
} satisfies Meta<typeof ArtistNotificationsEmailFrame>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
