import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { proofPasteText } from '@/lib/claim/artist-proof';
import { USERNAME_MAX_LENGTH } from '@/lib/validation/username-core';
import { CopyProofText } from './CopyProofText';

const CODE = 'jovie-verify-7KQ2M9XA';

const meta = {
  title: 'Claim/CopyProofText',
  component: CopyProofText,
  parameters: { layout: 'padded' },
  args: { text: proofPasteText('neonharbor', CODE, 'spotify_bio') },
} satisfies Meta<typeof CopyProofText>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** The browser refused the clipboard, so the button says to select the text. */
export const ErrorClipboardRefused: Story = {
  play: async ({ canvasElement }) => {
    const own = Object.getOwnPropertyDescriptor(navigator, 'clipboard');
    const execCommand = document.execCommand;
    Object.defineProperty(navigator, 'clipboard', {
      configurable: true,
      value: { writeText: () => Promise.reject(new Error('refused')) },
    });
    document.execCommand = () => false;
    try {
      const canvas = within(canvasElement);
      await userEvent.click(canvas.getByRole('button'));
      await expect(
        await canvas.findByRole('button', { name: 'Select Text To Copy' })
      ).toBeVisible();
    } finally {
      document.execCommand = execCommand;
      if (own) Object.defineProperty(navigator, 'clipboard', own);
      else Reflect.deleteProperty(navigator, 'clipboard');
    }
  },
};

export const LongContentHandle: Story = {
  args: {
    text: proofPasteText('n'.repeat(USERNAME_MAX_LENGTH), CODE, 'spotify_bio'),
  },
};

export const Rtl: Story = {
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};
