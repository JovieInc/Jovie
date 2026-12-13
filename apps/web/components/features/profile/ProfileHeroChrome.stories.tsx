import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  HeroNotifyAction,
  HeroPlayAction,
  HeroShareAction,
} from './ProfileHeroChrome';

/**
 * Icon chrome over the hero art: share, notify and play sit in the top-right
 * corner and beside the artist name. Rendered together here so the cluster is
 * reviewable as one control group; the hero composition itself lives in
 * ProfileHeroCard.
 */
const HeroBackdrop: Decorator = function HeroBackdrop(Story) {
  return (
    <div className='flex items-center gap-2 rounded-3xl bg-media-scrim p-6'>
      <Story />
    </div>
  );
};

const noop = () => {};

const meta = {
  title: 'Features/Profile/ProfileHeroChrome',
  component: HeroShareAction,
  parameters: { layout: 'centered' },
  args: { artistName: 'Ada Vale', shareSuccess: false, onShare: noop },
  decorators: [HeroBackdrop],
} satisfies Meta<typeof HeroShareAction>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Share, notify and play as they ship in the hero. */
export const ChromeCluster: Story = {
  render: () => (
    <>
      <HeroShareAction
        artistName='Ada Vale'
        shareSuccess={false}
        onShare={noop}
      />
      <HeroNotifyAction artistName='Ada Vale' onBellClick={noop} />
      <HeroPlayAction artistName='Ada Vale' onPlayClick={noop} />
    </>
  ),
};
