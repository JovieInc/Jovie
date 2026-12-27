import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { DspServiceIconUse } from '@/components/atoms/DspServiceIcon';
import { DspServiceIconSprite } from './DspServiceIconSprite';

const PROVIDERS = ['spotify', 'apple_music', 'youtube_music', 'soundcloud'];

const meta = {
  title: 'Marketing/DspServiceIconSprite',
  component: DspServiceIconSprite,
  parameters: {
    layout: 'centered',
  },
  args: {
    providers: PROVIDERS,
  },
} satisfies Meta<typeof DspServiceIconSprite>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Each glyph written once; every icon below points at it. */
export const Default: Story = {
  render: args => (
    <div className='flex items-center gap-4'>
      <DspServiceIconSprite {...args} />
      {PROVIDERS.map(provider => (
        <DspServiceIconUse key={provider} provider={provider} />
      ))}
    </div>
  ),
};

/** No providers: the sprite writes an empty, hidden svg and nothing shows. */
export const Empty: Story = {
  args: {
    providers: [],
  },
};
