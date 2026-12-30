import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HouseProfileRows } from './HouseProfileRows';

const meta = {
  title: 'Profile/HouseProfileRows',
  component: HouseProfileRows,
} satisfies Meta<typeof HouseProfileRows>;
export default meta;
export const About: StoryObj<typeof meta> = {
  args: {
    intro: 'Made by Jovie Technology Inc.',
    rows: [
      { topic: 'About', href: '/about' },
      { topic: 'Support', href: '/support' },
    ],
  },
};
