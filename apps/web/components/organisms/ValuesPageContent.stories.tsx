import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import {
  MARKETING_STORY_DESCRIPTION,
  marketingFullscreenParameters,
} from '../marketing/storybook/marketingStoryMeta';
import { ValuesPageContent } from './ValuesPageContent';

export const VALUES_STORY_RECEIPT = {
  registryId: 'web-values',
  route: '/values',
  source: 'apps/web/components/organisms/ValuesPageContent.tsx',
  sourceExport: 'ValuesPageContent',
  storyExport: 'WebValues',
  proofScope: 'system-b-body-only',
  implementation: 'exact-production-body',
} as const;

const meta = {
  title: 'Marketing/Routes/Values',
  component: ValuesPageContent,
  parameters: {
    ...marketingFullscreenParameters,
    chromatic: { viewports: [390, 1440] },
    docs: {
      description: {
        component: `${MARKETING_STORY_DESCRIPTION} Exact System B production body for web-values. Route metadata and breadcrumbs live in the App Router page.`,
      },
    },
    pen: {
      ...VALUES_STORY_RECEIPT,
    },
  },
  tags: ['autodocs'],
} satisfies Meta<typeof ValuesPageContent>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WebValues: Story = {};
