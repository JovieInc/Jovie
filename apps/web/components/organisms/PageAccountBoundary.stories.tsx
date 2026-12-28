import '../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { PageAccountBoundary } from './PageAccountBoundary';

const meta = {
  title: 'Organisms/PageAccountBoundary',
  component: PageAccountBoundary,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof PageAccountBoundary>;

export default meta;
type Story = StoryObj<typeof meta>;

/** The account has not changed, so the wrapped page shows as it is. */
export const Default: Story = {
  args: {
    accountId: 'account-a',
    sessionUserId: null,
    children: <main className='p-6 text-app text-primary-token'>Tasks</main>,
  },
};
