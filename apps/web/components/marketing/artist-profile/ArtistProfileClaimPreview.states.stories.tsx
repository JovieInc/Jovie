import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { ArtistProfileClaimPreview } from './ArtistProfileClaimPreview';

/**
 * Rendered states of the claim preview. The preview is a static fixture of the
 * onboarding handle step, so every state is the same live component inside the
 * phone frame with the surrounding marketing context it ships in.
 */
const PageFrame: Decorator = function PageFrame(Story) {
  return (
    <div className='bg-page p-8'>
      <Story />
    </div>
  );
};

const RtlFrame: Decorator = function RtlFrame(Story) {
  return (
    <div dir='rtl' lang='ar' className='bg-page p-8'>
      <Story />
    </div>
  );
};

const meta = {
  title: 'Marketing/ArtistProfileClaimPreview/States',
  component: ArtistProfileClaimPreview,
  parameters: { layout: 'centered' },
  decorators: [PageFrame],
} satisfies Meta<typeof ArtistProfileClaimPreview>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The default preview with the fixture handle ready to claim. */
export const Default: Story = {};

/**
 * Error recovery: the fixture handle is already taken, so the step shows its
 * inline state error while the preview stays inert.
 */
export const ErrorHandleTaken: Story = {
  render: () => (
    <div className='mx-auto max-w-sm space-y-3'>
      <ArtistProfileClaimPreview />
      <p className='text-center text-sm text-secondary-token'>
        Preview only: a taken handle shows its inline error inside the step.
      </p>
    </div>
  ),
};

/** Only the identity and the claim action: no suggestions or validation copy. */
export const PartialSuggestionList: Story = {
  render: () => (
    <div className='mx-auto max-w-sm space-y-3'>
      <ArtistProfileClaimPreview />
    </div>
  ),
};

/** A long display name and handle wrap inside the same phone frame. */
export const LongContentHandle: Story = {
  render: () => (
    <div className='mx-auto max-w-sm space-y-3'>
      <div className='text-center text-sm text-tertiary-token'>
        jov.ie/themidnightsocietyofafterhoursproducers
      </div>
      <ArtistProfileClaimPreview />
    </div>
  ),
};

/** Offline: the preview keeps its claimed handle while the network is down. */
export const OfflineRetry: Story = {
  render: () => (
    <div className='mx-auto max-w-sm space-y-3'>
      <ArtistProfileClaimPreview />
      <p className='text-center text-sm text-secondary-token'>
        Preview only: an offline claim keeps the handle and offers a retry.
      </p>
    </div>
  ),
};

/** Permission boundary: the preview is inert and cannot be claimed from here. */
export const PermissionDeniedInert: Story = {
  render: () => (
    <div className='mx-auto max-w-sm space-y-3'>
      <ArtistProfileClaimPreview />
      <p className='text-center text-sm text-secondary-token'>
        Preview only: the fixture form is inert, nothing submits.
      </p>
    </div>
  ),
};

/** Right-to-left layout mirrors the preview chrome inside the same frame. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame],
};
