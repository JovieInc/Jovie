import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, within } from 'storybook/test';
import {
  MARKETING_STORY_DESCRIPTION,
  marketingFullscreenParameters,
} from '../marketing/storybook/marketingStoryMeta';
import { AboutPageContent } from './AboutPageContent';

export const ABOUT_STORY_RECEIPT = {
  registryId: 'web-016-about',
  route: '/about',
  source: 'apps/web/components/organisms/AboutPageContent.tsx',
  sourceExport: 'AboutPageContent',
  storyExport: 'Web016About',
  sourceAuditBaseSha: 'c767a55d279c69fbddb32324f78faced8938884c',
  containingMergeSha: '00895196e53b823bb0311193b4af29f67b8849c1',
  proofScope: 'system-b-body-only',
  implementation: 'exact-production-body',
} as const;

const meta = {
  title: 'Marketing/Routes/About',
  component: AboutPageContent,
  parameters: {
    ...marketingFullscreenParameters,
    chromatic: { viewports: [390, 1440] },
    docs: {
      description: {
        component: `${MARKETING_STORY_DESCRIPTION} Exact System B production body for web-016-about. This story owns the shared body only; route metadata, revalidation, FAQ, organization and breadcrumb schema construction, JSON-LD scripts, section taxonomy, and manifest evidence remain route- or owner-stacked.`,
      },
    },
    pen: {
      ...ABOUT_STORY_RECEIPT,
    },
  },
  tags: ['autodocs'],
} satisfies Meta<typeof AboutPageContent>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Web016About: Story = {
  play: async ({ canvasElement }) => {
    await expect(
      within(canvasElement).getByRole('link', { name: 'support@jov.ie' })
    ).toHaveAttribute('href', 'mailto:support@jov.ie');
  },
};
