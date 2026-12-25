import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HOMEPAGE_EDITORIAL_COPY as copy } from '@/data/homepageEditorialCopy';
import { RealCapture } from '../homepage/v3/RealCapture';
import {
  MarketingFeatureBeside,
  MarketingFeatureWide,
} from './MarketingFeatureLayouts';

const meta = {
  title: 'Marketing/FeatureLayouts',
  parameters: { layout: 'fullscreen' },
} satisfies Meta;
export default meta;
type Story = StoryObj<typeof meta>;
const owner =
  'apps/web/components/marketing/MarketingFeatureLayouts.stories.tsx';
const profile = {
  owner,
  headingId: 'profile',
  title: copy.profile.headline,
  support: copy.profile.body,
};
export const Empty: Story = {
  render: () => (
    <MarketingFeatureBeside {...profile}>{null}</MarketingFeatureBeside>
  ),
};
export const Partial: Story = {
  render: () => (
    <MarketingFeatureBeside {...profile} support=''>
      <RealCapture capture='profileRelease' />
    </MarketingFeatureBeside>
  ),
};
export const LongContent: Story = {
  render: () => (
    <MarketingFeatureBeside
      {...profile}
      support={[copy.profile.body, copy.releases.body].join(' ')}
    >
      <RealCapture capture='profileRelease' />
    </MarketingFeatureBeside>
  ),
};
export const Rtl: Story = {
  render: () => (
    <div dir='rtl'>
      <MarketingFeatureWide
        {...profile}
        title={copy.audience.headline}
        support={copy.audience.body}
      >
        <RealCapture capture='audienceMobile' />
      </MarketingFeatureWide>
    </div>
  ),
};
