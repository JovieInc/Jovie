import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { marketingFullscreenParameters } from '@/components/marketing/storybook/marketingStoryMeta';
import { LazyPublicPageShell } from './LazyPublicPageShell';
import { NotFoundPageContent } from './NotFoundPageContent';

const meta = {
  title: 'Site/LazyPublicPageShell',
  component: LazyPublicPageShell,
  parameters: marketingFullscreenParameters,
  tags: ['autodocs'],
} satisfies Meta<typeof LazyPublicPageShell>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The root 404, as `app/not-found.tsx` frames it. */
export const RootNotFound: Story = {
  args: {
    canonicalMarketingHeader: true,
    className: 'system-b-root-not-found-page system-b-marketing dark',
    children: <NotFoundPageContent variant='generic' surface='root' />,
  },
};
