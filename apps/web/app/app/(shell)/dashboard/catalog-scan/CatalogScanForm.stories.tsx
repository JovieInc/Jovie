import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect } from 'storybook/test';
import { CatalogScanForm } from './CatalogScanForm';

const meta = {
  title: 'App/Catalog Scan',
  component: CatalogScanForm,
  args: {
    canScan: true,
    scan: async () => ({
      status: 'scanned',
      appleMusic: {
        status: 'loaded',
        limited: false,
        releases: [
          { id: 'apple-1', title: 'Summer EP', releaseDate: '2025-06-13' },
        ],
      },
      musicBrainz: {
        status: 'loaded',
        limited: false,
        releases: [
          { id: 'mb-1', title: 'Night Drive', releaseDate: '2024-02-09' },
        ],
      },
    }),
  },
} satisfies Meta<typeof CatalogScanForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ProviderResults: Story = {
  play: async ({ canvas, userEvent }) => {
    await userEvent.click(canvas.getByRole('button', { name: 'Scan Catalog' }));
    await expect(await canvas.findByText('Summer EP')).toBeVisible();
    await expect(await canvas.findByText('Night Drive')).toBeVisible();
  },
};
