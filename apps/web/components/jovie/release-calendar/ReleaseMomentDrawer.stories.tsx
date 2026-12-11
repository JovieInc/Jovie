import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import {
  DEMO_MOMENTS,
  type DemoMoment,
} from '@/lib/release-planning/demo-plan';
import { ReleaseMomentDrawer } from './ReleaseMomentDrawer';

const sampleMoment = DEMO_MOMENTS[0] as DemoMoment;

const meta = {
  title: 'Features/Releases/ReleaseMomentDrawer',
  component: ReleaseMomentDrawer,
  parameters: { layout: 'fullscreen' },
  args: { moment: sampleMoment, onClose: fn() },
} satisfies Meta<typeof ReleaseMomentDrawer>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** No moment selected: the sheet stays closed and renders nothing. */
export const Closed: Story = { args: { moment: null } };
