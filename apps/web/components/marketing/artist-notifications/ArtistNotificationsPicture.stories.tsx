import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { getProductShot } from '@/lib/screenshots/product-shots';
import { ArtistNotificationsPicture } from './ArtistNotificationsPicture';

const meta = {
  title: 'Marketing/Artist Notifications/ArtistNotificationsPicture',
  component: ArtistNotificationsPicture,
  args: {
    shot: getProductShot('notifications-audience'),
    sizes: '92vw',
  },
} satisfies Meta<typeof ArtistNotificationsPicture>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};
