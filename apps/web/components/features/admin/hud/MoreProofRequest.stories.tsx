import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { MoreProofRequest } from './MoreProofRequest';

const meta = {
  title: 'Features/Admin/Hud/MoreProofRequest',
  component: MoreProofRequest,
  parameters: { layout: 'padded' },
  args: {
    profileId: 'story-profile',
    disabled: false,
    onAsked: () => undefined,
  },
} satisfies Meta<typeof MoreProofRequest>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** Another decision is being saved. */
export const Disabled: Story = { args: { disabled: true } };

/** The request failed, so nothing was asked of the artist. */
export const ErrorNotRecorded: Story = {
  beforeEach: () => {
    const originalFetch = globalThis.fetch;
    globalThis.fetch = async (input, init) =>
      String(input).includes('/more-proof')
        ? new Response('nope', { status: 500 })
        : originalFetch(input, init);
    return () => {
      globalThis.fetch = originalFetch;
    };
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'Ask For More Proof' })
    );
    await expect(await canvas.findByRole('alert')).toHaveTextContent(
      'Not recorded. Try again.'
    );
  },
};
