import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  ArtistNotificationsCountdown,
  ArtistNotificationsInboxProof,
} from './ArtistNotificationsProductProof';
import './ArtistNotificationsStory.css';

const meta = {
  title: 'Marketing/Artist Notifications/Product Proof',
  component: ArtistNotificationsInboxProof,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof ArtistNotificationsInboxProof>;

export default meta;
type Story = StoryObj<typeof meta>;

export const PendingConfirmation: Story = {};

export const ReleaseCountdown: Story = {
  render: () => <ArtistNotificationsCountdown />,
};
