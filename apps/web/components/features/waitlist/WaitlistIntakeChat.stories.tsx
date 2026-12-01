import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { playReadyToSaveIntake } from '@/tests/fixtures/onboarding-profile-preview';
import { WaitlistIntakeChat } from './WaitlistIntakeChat';

const meta = {
  title: 'Features/Waitlist/WaitlistIntakeChat',
  component: WaitlistIntakeChat,
  parameters: {
    layout: 'fullscreen',
    jovie: {
      uncoveredProps: ['disabled'],
    },
  },
  args: {
    userEmail: 'artist@example.com',
  },
} satisfies Meta<typeof WaitlistIntakeChat>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

export const ReadyToSave: Story = {
  parameters: { chromatic: { viewports: [390, 1440] } },
  play: playReadyToSaveIntake,
};
