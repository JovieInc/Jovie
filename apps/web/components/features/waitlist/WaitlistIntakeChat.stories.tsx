import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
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
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    for (const answer of [
      'artist',
      'https://instagram.com/artist',
      null,
      null,
      'A new single rollout',
      'Keeping assets organized',
    ]) {
      if (answer === null) {
        await userEvent.click(canvas.getByRole('button', { name: 'Skip' }));
      } else {
        await userEvent.type(canvas.getByRole('textbox'), answer);
        await userEvent.click(
          canvas.getByRole('button', { name: 'Send answer' })
        );
      }
    }
    const answer = canvas.getByRole('textbox');
    await userEvent.type(answer, 'Reach more listeners');
    const conversation = canvas.getByRole('log', {
      name: 'Access Request Conversation',
    });
    await expect(conversation.scrollHeight).toBeGreaterThan(
      conversation.clientHeight
    );
    for (const element of [
      canvas.getByRole('heading', { name: 'Request Access' }),
      answer,
      canvas.getByRole('button', { name: 'Save request' }),
    ]) {
      const bounds = element.getBoundingClientRect();
      await expect(bounds.top).toBeGreaterThanOrEqual(0);
      await expect(bounds.bottom).toBeLessThanOrEqual(window.innerHeight);
    }
  },
};
