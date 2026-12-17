import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { JovieMarkElectricArtwork } from './JovieMarkElectric';

/**
 * The hook-free Jovie mark artwork. The stateful owner that reads reduced
 * motion and mints ids lives in `molecules/JovieMarkElectric`; these stories
 * exercise the primitive's own props.
 */
const meta = {
  title: 'Atoms/JovieMarkElectricArtwork',
  component: JovieMarkElectricArtwork,
  parameters: {
    layout: 'centered',
    backgrounds: { default: 'dark' },
  },
  args: {
    size: 128,
    safeId: 'storybook-jovie-mark-artwork',
  },
} satisfies Meta<typeof JovieMarkElectricArtwork>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Spark: Story = { args: { showSpark: true } };

export const SettledTrace: Story = {
  args: { showSpark: false, settledSpark: true },
};

export const Static: Story = {
  args: { showSpark: false, settledSpark: false },
};
