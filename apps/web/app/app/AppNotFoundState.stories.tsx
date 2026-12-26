import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { getNotFoundCopy } from '@/lib/routing/not-found-copy';
import { AppNotFoundState } from './AppNotFoundState';

const meta = {
  title: 'App/Not Found',
  component: AppNotFoundState,
  parameters: { layout: 'fullscreen' },
  args: getNotFoundCopy('generic'),
  decorators: [
    Story => (
      <div className='relative flex h-160 w-full overflow-hidden bg-base'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof AppNotFoundState>;

export default meta;
type Story = StoryObj<typeof meta>;

export const WrongAddress: Story = {};
