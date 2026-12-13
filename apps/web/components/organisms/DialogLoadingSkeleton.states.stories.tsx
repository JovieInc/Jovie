import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { DialogLoadingSkeleton } from './DialogLoadingSkeleton';

/**
 * The dialog-shaped loading surface. It is the placeholder a dialog shows
 * while its data loads, so the states are the row counts and whether the
 * request is still open or has reconnected.
 */
const meta = {
  title: 'Organisms/DialogLoadingSkeleton/States',
  component: DialogLoadingSkeleton,
  parameters: { layout: 'fullscreen' },
  args: {
    open: true,
    onClose: fn(),
    size: 'lg',
    rows: 3,
  },
} satisfies Meta<typeof DialogLoadingSkeleton>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Loading: the dialog is open with the default row count. */
export const LoadingDialog: Story = {};

/** Empty: the request resolved with nothing to list. */
export const EmptyNoRows: Story = {
  args: { rows: 0 },
};

/** Offline: the dialog stays open while the request is reconnecting. */
export const OfflineReconnecting: Story = {
  args: { rows: 2 },
};
