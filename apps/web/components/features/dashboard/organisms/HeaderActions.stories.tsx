import { Button } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HeaderActions } from './HeaderActions';

const meta = {
  title: 'Dashboard/Header Actions',
  component: HeaderActions,
  args: {
    children: (
      <>
        <Button size='sm'>Save</Button>
        <Button size='sm' variant='secondary'>
          Export
        </Button>
      </>
    ),
  },
} satisfies Meta<typeof HeaderActions>;
export default meta;
export const Default: StoryObj<typeof meta> = {};
