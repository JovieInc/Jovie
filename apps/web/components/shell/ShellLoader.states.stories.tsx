import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ShellLoader } from './ShellLoader';

/** State coverage for the cold-start bloom; Bloom and Reveal live in ShellLoader.stories.tsx. */
const meta = {
  title: 'Shell/ShellLoader States',
  component: ShellLoader,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof ShellLoader>;

export default meta;
type Story = StoryObj<typeof meta>;

/**
 * Empty: `phase='done'` unmounts the overlay, so the shell shows nothing from
 * it and the first paint behind it owns the screen.
 */
export const EmptyAfterDone: Story = {
  args: { phase: 'done' },
  render: () => (
    <div className='grid h-64 w-full place-items-center bg-page text-sm text-secondary-token'>
      <ShellLoader phase='done' />
      <span>The app is interactive; the loader renders nothing.</span>
    </div>
  ),
};
