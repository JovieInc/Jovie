import '../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PageAccountNotice } from './PageAccountBoundary';

const meta = {
  title: 'Organisms/PageAccountBoundary',
  component: PageAccountNotice,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof PageAccountNotice>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Seen when returning to a tab after signing in to another account. */
export const Default: Story = {
  args: {
    change: { reason: 'account-changed', refused: false, unsavedText: null },
  },
};

/** The server refused a write from a page opened for another account. */
export const PermissionDenied: Story = {
  args: {
    change: {
      reason: 'account-changed',
      refused: true,
      unsavedText: 'Send the master to the distributor',
    },
  },
};

export const ArtistChanged: Story = {
  args: {
    change: { reason: 'artist-changed', refused: true, unsavedText: null },
  },
};

export const OutOfDatePage: Story = {
  args: {
    change: {
      reason: 'page-account-missing',
      refused: true,
      unsavedText: null,
    },
  },
};

export const RtlOverflow: Story = {
  args: PermissionDenied.args,
  render: args => (
    <div dir='rtl'>
      <PageAccountNotice {...args} />
    </div>
  ),
};
