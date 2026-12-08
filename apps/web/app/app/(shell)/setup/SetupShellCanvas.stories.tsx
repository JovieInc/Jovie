import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { SetupShellCanvas } from './SetupShellCanvas';

const meta = {
  title: 'App/Setup/Shell canvas',
  component: SetupShellCanvas,
  parameters: { layout: 'fullscreen' },
  render: () => (
    <div className='relative flex h-160 w-full overflow-hidden bg-base'>
      <SetupShellCanvas />
    </div>
  ),
} satisfies Meta<typeof SetupShellCanvas>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Slice 1 placeholder: guided steps compose here in slice 2. */
export const PlaceholderCanvas: Story = {};

export const PlaceholderCanvasNarrow: Story = {
  parameters: { viewport: { defaultViewport: 'mobile1' } },
};
