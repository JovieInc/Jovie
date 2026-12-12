import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import type React from 'react';
import { SmartLinkClaimView } from './SmartLinkClaimView';

/**
 * Rendered states of the smart-link claim list. The default stories live in
 * SmartLinkClaimView.stories.tsx.
 */
const RtlFrame = (Story: () => React.JSX.Element) => (
  <div dir='rtl' lang='ar'>
    <Story />
  </div>
);

const meta = {
  title: 'Features/SmartLinks/SmartLinkClaimView/States',
  component: SmartLinkClaimView,
  parameters: { layout: 'fullscreen' },
  args: { code: 'abcd2345', title: 'Midnight Drive', rows: [] },
} satisfies Meta<typeof SmartLinkClaimView>;

export default meta;
type Story = StoryObj<typeof meta>;

/** A free link whose credits match no artist profile yet. */
export const EmptyRows: Story = {
  args: { rows: [], title: null },
};

/** Long credited names and a long link title wrap the claim rows. */
export const LongContentNames: Story = {
  args: {
    title: 'Midnight Drive (After-Hours Extended Club Mix)',
    rows: [
      {
        name: 'The Midnight Society Of After-Hours Romantic Producers',
        profile: { handle: 'midnightsociety', isClaimed: false },
      },
      {
        name: 'Nova Reyes and the Downtown Choir of Los Angeles',
        profile: { handle: 'novareyes', isClaimed: true },
      },
    ],
  },
};

/** Right-to-left layout mirrors the claim rows and footer links. */
export const RtlOverflow: Story = {
  args: {
    rows: [
      { name: 'نوفا رييس', profile: { handle: 'novareyes', isClaimed: false } },
    ],
  },
  decorators: [RtlFrame],
};
