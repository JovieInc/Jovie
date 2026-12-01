import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { LibraryCatalogRenderFixture } from '@/lib/screen-cert/LibraryCatalogRenderFixture';

const meta = {
  title: 'Library/Catalog render fixture',
  component: LibraryCatalogRenderFixture,
  parameters: {
    layout: 'fullscreen',
    nextjs: { appDirectory: true },
    chromatic: { viewports: [390, 1440] },
  },
} satisfies Meta<typeof LibraryCatalogRenderFixture>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The exact PR-capture fixture, including both supported track layouts. */
export const Populated: Story = {};
