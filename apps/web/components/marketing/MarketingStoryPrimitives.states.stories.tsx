import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { ARTIST_NOTIFICATIONS_COPY } from '@/data/artistNotificationsCopy';
import { ARTIST_PROFILE_COPY } from '@/data/artistProfileCopy';
import {
  ArtistNotificationFloatingCardView,
  ArtistProfileCaptureVisual,
  ArtistProfileReactivationVisual,
  ExampleLabel,
} from './MarketingStoryPrimitives';

/**
 * Rendered states of the marketing story primitives. The default stories live
 * in MarketingStoryPrimitives.stories.tsx.
 */
const CanvasFrame: Decorator = function CanvasFrame(Story) {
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
  title: 'Marketing/MarketingStoryPrimitives/States',
  component: ArtistNotificationFloatingCardView,
  parameters: { layout: 'centered' },
  args: { card: ARTIST_NOTIFICATIONS_COPY.hero.floatingCards[0] },
  decorators: [CanvasFrame],
} satisfies Meta<typeof ArtistNotificationFloatingCardView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Example labels with no copy behind them. */
export const EmptyLabel: StoryObj<typeof ExampleLabel> = {
  render: () => <ExampleLabel>{''}</ExampleLabel>,
};

/** A floating card with no detail line. */
export const PartialFloatingCard: Story = {
  args: {
    card: {
      ...ARTIST_NOTIFICATIONS_COPY.hero.floatingCards[0],
      detail: '',
    },
  },
};

/** Long notification copy wraps inside the same floating card. */
export const LongContentCopy: Story = {
  args: {
    card: {
      ...ARTIST_NOTIFICATIONS_COPY.hero.floatingCards[0],
      title: 'Never Say A Word (After-Hours Extended Club Mix) is out now',
      detail:
        'Tim White just released a new single. Follow the profile to hear every release, tour announcement and merch drop first.',
    },
  },
};

/** The reactivation notification with long copy in the same frame. */
export const LongContentReactivation: StoryObj<
  typeof ArtistProfileReactivationVisual
> = {
  render: () => (
    <ArtistProfileReactivationVisual
      notification={{
        ...ARTIST_PROFILE_COPY.capture.notification,
        title: 'Your fans are listening right now',
        detail:
          'Three thousand people opened your profile this week and most of them never saw your latest release. One alert would reach all of them.',
      }}
      reactivation={ARTIST_PROFILE_COPY.reactivation}
    />
  ),
};

/** Right-to-left layout mirrors the notification chrome. */
export const RtlOverflow: Story = {
  args: {
    card: ARTIST_NOTIFICATIONS_COPY.hero.floatingCards[0],
  },
  decorators: [RtlFrame],
};

/** The capture visual in its settled state, held for review. */
export const CaptureSettled: StoryObj<typeof ArtistProfileCaptureVisual> = {
  render: () => (
    <ArtistProfileCaptureVisual capture={ARTIST_NOTIFICATIONS_COPY.capture} />
  ),
};
