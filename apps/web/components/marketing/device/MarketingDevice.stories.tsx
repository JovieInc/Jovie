import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HomeProfileShowcaseSurface } from '@/features/home/HomeProfileShowcase';
import { MarketingDevice } from './MarketingDevice';

const meta = {
  title: 'Marketing/Device/MarketingDevice',
  component: MarketingDevice,
  parameters: { layout: 'centered' },
  decorators: [
    Story => (
      <div className='bg-base p-16'>
        <Story />
      </div>
    ),
  ],
  args: {
    label: 'Tim White profile on a phone',
    width: 320,
    children: (
      <HomeProfileShowcaseSurface
        stateId='streams-latest'
        hideJovieBranding={false}
        hideMoreMenu
      />
    ),
  },
} satisfies Meta<typeof MarketingDevice>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The real profile surface, interactive. */
export const LiveProfile: Story = {};

/** The real pay sheet, decorative, as on the /pay hero. */
export const DecorativePaySheet: Story = {
  args: {
    decorative: true,
    label: 'Pay sheet on a Jovie profile',
    children: (
      <HomeProfileShowcaseSurface
        stateId='tips-open'
        hideJovieBranding
        hideMoreMenu
      />
    ),
  },
};

/** Bottom crop: the lower third falls off to the page. */
export const CroppedBottom: Story = {
  args: { crop: 'bottom' },
};

/** Narrow width for a 320px mobile viewport. */
export const Narrow: Story = {
  args: { width: 260 },
};
