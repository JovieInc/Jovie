import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  MarketingGridBand,
  MarketingGridCell,
  MarketingOpticalGrid,
} from './MarketingOpticalGrid';

const meta = {
  title: 'Marketing/Primitives/MarketingOpticalGrid',
  component: MarketingOpticalGrid,
  parameters: { layout: 'fullscreen', themes: { themeOverride: 'dark' } },
  decorators: [
    Story => (
      <main className='bg-base py-8 text-primary-token'>
        <Story />
      </main>
    ),
  ],
} satisfies Meta<typeof MarketingOpticalGrid>;
export default meta;
type Story = StoryObj<typeof meta>;

const composition = (
  <>
    <MarketingGridBand>
      <MarketingGridCell id='lead' desktop={[1, 8]}>
        <h1 className='text-balance'>Marketing grid</h1>
        <p>These two cells share one grid and become full-width on mobile.</p>
      </MarketingGridCell>
      <MarketingGridCell id='support' desktop={[8, 13]}>
        <h2>Supporting content</h2>
        <p>The column overlay does not intercept pointer or keyboard input.</p>
      </MarketingGridCell>
    </MarketingGridBand>
    <MarketingGridBand>
      <MarketingGridCell id='full'>
        <h2>Full-width band</h2>
        <p>The same column edges apply across section boundaries.</p>
      </MarketingGridCell>
    </MarketingGridBand>
  </>
);

export const Default: Story = { args: { children: composition } };
export const Overlay: Story = {
  args: { children: composition, overlay: true },
};
