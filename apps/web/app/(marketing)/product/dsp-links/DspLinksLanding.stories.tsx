import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { DspLinksLanding } from './DspLinksLanding';

const meta = {
  title: 'Marketing/Product/DspLinksLanding',
  component: DspLinksLanding,
  parameters: {
    layout: 'fullscreen',
    docs: {
      description: {
        component:
          'Full /product/dsp-links landing page: Jovie finds Spotify, Apple Music and Deezer, then the suggestion, paste form, fan page and country stores.',
      },
    },
  },
} satisfies Meta<typeof DspLinksLanding>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Landing: Story = {};
