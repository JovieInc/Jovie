import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { SmartLinksProofSurface } from '@/app/(marketing)/smart-links/SmartLinksProofs';

const meta = {
  title: 'Marketing/Product/SmartLinksProofs',
  component: SmartLinksProofSurface,
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'The /demo/showcase/smart-links-proofs capture surface: each /smart-links section proof (cover shown, out, remembered app, every release, sign-up) drawn from the demo releases, as the product-shot renderer captures it.',
      },
    },
  },
} satisfies Meta<typeof SmartLinksProofSurface>;

export default meta;
type Story = StoryObj<typeof meta>;

export const CaptureSurface: Story = {};
