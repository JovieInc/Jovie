import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, fn, userEvent, within } from 'storybook/test';
import { MenuView } from './MenuView';

const meta = {
  title: 'Profile/Views/MenuView',
  component: MenuView,
  args: {
    onNavigate: fn(),
    hasReleases: true,
    hasTourDates: false,
    hasTip: true,
    hasContacts: true,
  },
  decorators: [
    Story => (
      <div className='bg-base p-6'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof MenuView>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {
  play: async ({ canvasElement, args }) => {
    const canvas = within(canvasElement);
    const actions = within(
      canvas.getByRole('group', { name: 'Profile Actions' })
    );
    await expect(canvas.queryByRole('menu')).not.toBeInTheDocument();
    const share = actions.getByRole('button', { name: 'Share Profile' });
    share.focus();
    await userEvent.tab();
    await expect(actions.getByRole('button', { name: 'Pay' })).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    await expect(args.onNavigate).toHaveBeenCalledWith('pay');
  },
};

export const WithReleaseCredits: Story = {
  args: { onOpenReleaseCredits: fn() },
};
