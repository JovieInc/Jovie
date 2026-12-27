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
          'Full /smart-links landing page on the shared feature-page parts: the route opening around the live streaming dial, release day, the remembered app, every release and the closing picture, with copy read from apps/web/data/marketing.',
      },
    },
  },
} satisfies Meta<typeof SmartLinksLanding>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Landing: Story = {};

/** Review only: the draft words (SMART_LINKS_DRAFT_COPY), not live yet. */
export const Drafts: Story = { args: { drafts: true } };
