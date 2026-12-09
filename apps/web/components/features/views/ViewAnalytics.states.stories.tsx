import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { ViewSignupCard } from './ViewAnalytics';

/**
 * Rendered states of the shared-view signup card. The default stories live in
 * ViewAnalytics.stories.tsx. ViewAnalytics itself tracks and renders nothing.
 */
const CanvasFrame: Decorator = function CanvasFrame(Story) {
  return (
    <div className='bg-page p-6'>
      <Story />
    </div>
  );
};

const RtlFrame: Decorator = function RtlFrame(Story) {
  return (
    <div dir='rtl' lang='ar' className='bg-page p-6'>
      <Story />
    </div>
  );
};

const meta = {
  title: 'Features/Views/ViewSignupCard/States',
  component: ViewSignupCard,
  parameters: { layout: 'padded' },
  decorators: [CanvasFrame],
} satisfies Meta<typeof ViewSignupCard>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The card with no surrounding view content. */
export const EmptySurroundingView: Story = {};

/** Long surrounding copy narrows the card without clipping its actions. */
export const LongContentContext: Story = {
  render: () => (
    <div className='max-w-md space-y-4'>
      <p className='text-sm text-secondary-token'>
        This view was shared by an agent and includes stats, tables, notes and
        embedded content from the last thirty days of listening activity across
        every platform the artist publishes to.
      </p>
      <ViewSignupCard />
    </div>
  ),
};

/** Right-to-left layout mirrors the card actions. */
export const RtlOverflow: Story = {
  decorators: [RtlFrame],
};
