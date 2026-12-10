import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { MarketingContainer } from './MarketingContainer';
import { MarketingDisplayHeading } from './MarketingDisplayHeading';

const meta = {
  title: 'Marketing/Primitives/MarketingDisplayHeading',
  component: MarketingDisplayHeading,
  parameters: { layout: 'fullscreen', themes: { themeOverride: 'dark' } },
  decorators: [
    Story => (
      <main className='bg-base py-8 text-primary-token'>
        <style>{`@font-face {
          font-family: Satoshi;
          src: url('/fonts/Satoshi-Latin.woff2') format('woff2');
          font-weight: 300 900;
          font-display: swap;
        }`}</style>
        <MarketingContainer width='page'>
          <Story />
        </MarketingContainer>
      </main>
    ),
  ],
} satisfies Meta<typeof MarketingDisplayHeading>;
export default meta;
type Story = StoryObj<typeof meta>;

export const Hero: Story = { args: { as: 'h1', children: 'Work to a beat' } };
export const Section: Story = {
  args: { as: 'h2', children: 'Find the right fans' },
};
