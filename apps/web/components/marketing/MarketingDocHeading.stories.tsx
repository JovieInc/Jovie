import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { MarketingDocHeading } from './MarketingDocHeading';

const meta = {
  title: 'Marketing/MarketingDocHeading',
  component: MarketingDocHeading,
  parameters: {
    layout: 'padded',
  },
  render: args => (
    <div>
      <MarketingDocHeading {...args} />
      <p className='mt-4 text-base leading-relaxed text-secondary-token'>
        Jovie uses URL versioning. Additive fields and backward-compatible
        changes remain within the active version; breaking request or response
        changes receive a new major URL version.
      </p>
    </div>
  ),
} satisfies Meta<typeof MarketingDocHeading>;

export default meta;
type Story = StoryObj<typeof meta>;

// Real /api-versioning section heading.
export const Versioning: Story = {
  args: {
    id: 'versioning-heading',
    children: 'Versioning',
  },
};
