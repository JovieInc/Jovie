import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PreSaveStoryLanding } from '@/app/(marketing)/product/pre-save/unreleased/PreSaveStoryLanding';
import { MarketingHeader } from '@/components/site/MarketingHeader';

const meta = {
  title: 'Marketing/Product/UnreleasedPreSave',
  component: PreSaveStoryLanding,
  parameters: {
    layout: 'fullscreen',
    nextjs: { appDirectory: true },
    viewport: {
      options: {
        desktop: {
          name: 'Desktop 1440',
          styles: { width: '1440px', height: '900px' },
        },
        mobile: {
          name: 'Mobile 390',
          styles: { width: '390px', height: '844px' },
        },
      },
    },
  },
  decorators: [
    Story => (
      <div className='dark bg-base'>
        <MarketingHeader canonicalMarketing />
        <main className='pt-16'>
          <Story />
        </main>
      </div>
    ),
  ],
} satisfies Meta<typeof PreSaveStoryLanding>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Desktop: Story = {
  globals: { viewport: { value: 'desktop', isRotated: false } },
};
export const Mobile: Story = {
  globals: { viewport: { value: 'mobile', isRotated: false } },
};
