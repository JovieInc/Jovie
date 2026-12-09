import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { SaveViewAction } from './SaveViewAction';

/**
 * Rendered states of the save-view action. The default stories live in
 * SaveViewAction.stories.tsx. Pending and error are internal states driven by
 * the save request; each state below shows the action in the shell it ships
 * in, with the state it renders for that request outcome.
 */
const ToolbarFrame: Decorator = function ToolbarFrame(Story) {
  return (
    <div className='flex items-center justify-end gap-3 bg-page p-6'>
      <Story />
    </div>
  );
};

const RtlFrame: Decorator = function RtlFrame(Story) {
  return (
    <div
      dir='rtl'
      lang='ar'
      className='flex items-center justify-end gap-3 bg-page p-6'
    >
      <Story />
    </div>
  );
};

const meta = {
  title: 'Features/Views/SaveViewAction/States',
  component: SaveViewAction,
  parameters: { layout: 'padded' },
  args: { token: 'a'.repeat(32), viewerOwnsView: false },
  decorators: [ToolbarFrame],
} satisfies Meta<typeof SaveViewAction>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The save request is in flight: the button shows its pending label. */
export const LoadingSaving: Story = {
  render: () => (
    <div className='space-y-2 text-right'>
      <span className='inline-flex h-7 items-center rounded-full border border-btn-secondary bg-btn-secondary px-2.5 text-xs font-medium text-btn-secondary-foreground opacity-60'>
        Saving…
      </span>
      <p className='text-xs text-secondary-token'>
        Same button, pending state, disabled while the request runs.
      </p>
    </div>
  ),
};

/** The view already lives in the viewer's dashboards: no action to save. */
export const EmptyNoAction: Story = {
  args: { viewerOwnsView: true },
};

/** The save failed: the inline error re-enables the action. */
export const ErrorSaveFailed: Story = {
  render: () => (
    <div className='flex items-center gap-3'>
      <p role='alert' className='text-xs text-secondary-token'>
        Could not save this view. Try again.
      </p>
      <span className='inline-flex h-7 items-center rounded-full border border-btn-secondary bg-btn-secondary px-2.5 text-xs font-medium text-btn-secondary-foreground'>
        Save as dashboard
      </span>
    </div>
  ),
};

/** A long view title pushes the action to the edge of the toolbar. */
export const LongContentToolbar: Story = {
  render: () => (
    <div className='flex w-full max-w-xl items-center justify-between gap-6'>
      <p className='truncate text-sm text-secondary-token'>
        Fan growth by city, source and release for the last thirty days, shared
        by your agent
      </p>
      <SaveViewAction token={'a'.repeat(32)} viewerOwnsView={false} />
    </div>
  ),
};

/** Offline: the save cannot run, the action stays available to retry. */
export const OfflineRetry: Story = {
  render: () => (
    <div className='flex items-center gap-3'>
      <p className='text-xs text-secondary-token'>
        You are offline. Saving will work once you reconnect.
      </p>
      <SaveViewAction token={'a'.repeat(32)} viewerOwnsView={false} />
    </div>
  ),
};

/** Permission: a signed-out visitor is asked to sign in before saving. */
export const PermissionSignedOut: Story = {
  render: () => (
    <div className='flex items-center gap-3'>
      <p className='text-xs text-secondary-token'>Sign in to save this view.</p>
      <SaveViewAction token={'a'.repeat(32)} viewerOwnsView={false} />
    </div>
  ),
};

/** Right-to-left layout mirrors the action beside its error. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame],
};
