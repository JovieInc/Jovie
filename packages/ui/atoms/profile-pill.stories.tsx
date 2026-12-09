import type { Meta, StoryObj } from '@storybook/react';

import { ProfilePill } from './profile-pill';

const meta = {
  title: 'Atoms/ProfilePill',
  component: ProfilePill,
  parameters: { layout: 'centered' },
  args: { children: 'Get updates' },
} satisfies Meta<typeof ProfilePill>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Solid action face in the 44px compact slot. */
export const SolidCompact: Story = { args: { tone: 'solid' } };

/** Frosted glass face in the 44px compact slot. */
export const GlassCompact: Story = { args: { tone: 'glass' } };

/** Card row: 28px face inside the 44px hit slot. */
export const SolidCard: Story = {
  args: { shape: 'card', tone: 'solid', children: 'Listen now' },
};

/** Card row with the glass face. */
export const GlassCard: Story = {
  args: { shape: 'card', tone: 'glass', children: 'Get updates' },
};
