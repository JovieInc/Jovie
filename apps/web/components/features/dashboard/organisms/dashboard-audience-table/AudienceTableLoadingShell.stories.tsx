import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect } from 'storybook/test';
import { AudienceTableLoadingShell } from './AudienceTableLoadingShell';

const meta = {
  title:
    'Features/Dashboard/Organisms/DashboardAudienceTable/AudienceTableLoadingShell',
  component: AudienceTableLoadingShell,
  parameters: {
    layout: 'centered',
  },
} satisfies Meta<typeof AudienceTableLoadingShell>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement }) => {
    const rows = canvasElement.querySelectorAll('tbody tr');
    await expect(rows.length).toBeGreaterThan(0);
    for (const row of rows) {
      await expect(row.getBoundingClientRect().height).toBeCloseTo(44, 0);
    }
  },
};
