import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ButtonMorph } from './button.morph';

const meta: Meta<typeof ButtonMorph> = {
  title: 'Internal/Button morph',
  component: ButtonMorph,
  parameters: { layout: 'centered' },
};

export default meta;

type Story = StoryObj<typeof ButtonMorph>;

export const Idle: Story = {
  args: {
    surfaceClassName:
      'inline-flex items-center justify-center rounded-full border border-btn-primary bg-btn-primary px-4 py-2 text-btn-primary-foreground',
    state: 'idle',
    primary: true,
    destructive: false,
    children: 'Save changes',
  },
};
