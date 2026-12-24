import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ArtistNotificationsReleaseEmail } from './ArtistNotificationsReleaseEmail';

const meta = {
  title: 'Marketing/Artist Notifications/ArtistNotificationsReleaseEmail',
  component: ArtistNotificationsReleaseEmail,
} satisfies Meta<typeof ArtistNotificationsReleaseEmail>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
