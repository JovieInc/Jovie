import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import JoviePage from '@/app/jovie/page';
import { HouseProfile } from './HouseProfile';

const meta = {
  title: 'Profile/HouseProfile',
  component: HouseProfile,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof HouseProfile>;
export default meta;

export const Company: StoryObj = { render: () => <JoviePage /> };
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
