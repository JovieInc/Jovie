import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { marketingFullscreenParameters } from '../marketing/storybook/marketingStoryMeta';
import { ValuesPageContent } from './ValuesPageContent';

/**
 * State coverage for the values route body; WebValues lives in
 * ValuesPageContent.stories.tsx. The copy is a fixed marketing constant with
 * no data source, so empty and long-content cannot occur here.
 */
const meta = {
  title: 'Marketing/Routes/Values States',
  component: ValuesPageContent,
  parameters: {
    ...marketingFullscreenParameters,
  },
} satisfies Meta<typeof ValuesPageContent>;

export default meta;
type Story = StoryObj<typeof meta>;

/** RtlOverflow: the route body inside a right-to-left marketing shell. */
export const RtlArabicFrame: Story = {
  render: () => (
    <div dir='rtl' lang='ar'>
      <ValuesPageContent />
    </div>
  ),
};
