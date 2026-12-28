import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { HouseProfile } from './HouseProfile';

const meta = {
  title: 'Profile/HouseProfile',
  component: HouseProfile,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof HouseProfile>;
export default meta;

export const Company: StoryObj<typeof meta> = {
  args: {
    handle: 'jovie',
    title: 'Jovie',
    image: '/apple-touch-icon.png',
    children: (
      <p>A public profile for any creator. Easy to find, easy to reach.</p>
    ),
    about: <p>Made by Jovie Technology Inc.</p>,
  },
};
export const Support: StoryObj<typeof meta> = {
  args: {
    handle: 'chloe',
    title: "Chloe, Jovie's virtual support agent",
    image: '/images/chloe-portrait.png',
    children: (
      <p>
        Jovie&apos;s virtual support agent.
        <br />
        Not a real person.
      </p>
    ),
  },
};
