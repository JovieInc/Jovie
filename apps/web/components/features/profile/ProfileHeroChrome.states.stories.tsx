import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { HeroShareAction } from './ProfileHeroChrome';

/**
 * States of the hero icon chrome. The default stories live in
 * ProfileHeroChrome.stories.tsx; these show the share control after a copy,
 * and the cluster as it sits over hero art.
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
  title: 'Features/Profile/ProfileHeroChrome/States',
  component: HeroShareAction,
  parameters: { layout: 'centered' },
  args: { artistName: 'Ada Vale', shareSuccess: false, onShare: noop },
  decorators: [HeroBackdrop],
} satisfies Meta<typeof HeroShareAction>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The profile link was just copied: the label confirms and the icon turns into a check. */
export const CopiedState: Story = {
  args: { shareSuccess: true },
};
