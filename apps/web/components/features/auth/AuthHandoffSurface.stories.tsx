import { Button } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { AuthHandoffSurface } from './AuthHandoffSurface';

const meta = {
  title: 'Auth/AuthHandoffSurface',
  component: AuthHandoffSurface,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof AuthHandoffSurface>;

export default meta;
type Story = StoryObj<typeof meta>;

export const ReturnToJovie: Story = {
  args: {
    heading: 'Return to Jovie',
    description: 'Authentication is complete. Return to Jovie.',
    children: (
      <Button variant='primary' size='lg' className='mt-6 w-full'>
        Return to Jovie
      </Button>
    ),
  },
};

export const Completing: Story = {
  args: {
    heading: 'Completing sign-in',
    description: 'Jovie will open your workspace in a moment.',
    announce: true,
  },
};

export const Retry: Story = {
  args: {
    heading: 'Sign-in did not complete',
    description: 'Close this window and start sign-in again.',
    announce: true,
  },
};
