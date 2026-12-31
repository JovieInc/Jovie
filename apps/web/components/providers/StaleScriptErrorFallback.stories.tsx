import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { StaleScriptErrorFallback } from './StaleScriptErrorFallback';

const meta: Meta<typeof StaleScriptErrorFallback> = {
  title: 'Providers/StaleScriptErrorFallback',
  component: StaleScriptErrorFallback,
  parameters: {
    layout: 'fullscreen',
  },
};

export default meta;
type Story = StoryObj<typeof meta>;

export const OrdinaryError: Story = {
  args: {
    error: Object.assign(new Error('The page failed to render.'), {
      digest: 'stale-script-ordinary',
    }),
    reset: () => undefined,
    description: 'An unexpected error occurred.',
  },
};
