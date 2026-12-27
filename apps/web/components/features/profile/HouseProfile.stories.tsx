import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import ChloePage from '@/app/chloe/page';
import JoviePage from '@/app/jovie/page';
import { HouseProfile } from './HouseProfile';

const meta = {
  title: 'Profile/HouseProfile',
  component: HouseProfile,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof HouseProfile>;
export default meta;

export const Company: StoryObj = { render: () => <JoviePage /> };
export const Support: StoryObj = { render: () => <ChloePage /> };
