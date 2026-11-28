import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { MerchRightsConfirmButton } from './MerchRightsConfirmButton';

const meta = {
  title: 'Jovie/MerchRightsConfirmButton',
  component: MerchRightsConfirmButton,
  parameters: {
    layout: 'centered',
  },
  args: {
    pending: false,
    disabled: false,
    onClick: fn(),
  },
} satisfies Meta<typeof MerchRightsConfirmButton>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ args, canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.click(
      canvas.getByRole('button', { name: 'I own these rights' })
    );
    await expect(args.onClick).toHaveBeenCalledOnce();
  },
};

export const Pending: Story = {
  args: { pending: true, disabled: true },
};
