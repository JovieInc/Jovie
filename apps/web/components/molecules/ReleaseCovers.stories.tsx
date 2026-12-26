import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ReleaseCovers } from './ReleaseCovers';

const meta = {
  title: 'UI/Molecules/ReleaseCovers',
  component: ReleaseCovers,
  parameters: { layout: 'centered' },
} satisfies Meta<typeof ReleaseCovers>;

export default meta;
export const Default: StoryObj<typeof meta> = {};
