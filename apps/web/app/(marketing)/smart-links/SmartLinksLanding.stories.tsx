import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { SmartLinksLanding } from './SmartLinksLanding';

const meta = {
  title: 'Marketing/Product/SmartLinksLanding',
  component: SmartLinksLanding,
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Full /smart-links landing page composition: hero copy, the create-a-Smart-Link action, the live example link and the haptic streaming dial demo, with copy read from apps/web/data/marketing.',
      },
    },
  },
} satisfies Meta<typeof SmartLinksLanding>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Landing: Story = {};
