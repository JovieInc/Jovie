import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { ProfileExampleLink, ProfileIllustration } from './ProfileIllustration';

const meta = {
  title: 'Profile/ProfileIllustration',
  component: ProfileExampleLink,
  args: { href: '/artist', children: 'Ivo Lindqvist' },
  decorators: [
    Story => (
      <ProfileIllustration value>
        <Story />
      </ProfileIllustration>
    ),
  ],
} satisfies Meta<typeof ProfileExampleLink>;
export default meta;
export const DisplayOnly: StoryObj<typeof meta> = {};
export const LongContent: StoryObj<typeof meta> = {
  args: {
    children: 'Ivo Lindqvist & the Midnight Orchestra live in Stockholm',
  },
};
export const RtlOverflow: StoryObj<typeof meta> = {
  args: {
    children: <span dir='rtl'>تسجيل مباشر من الحفل الموسيقي في ستوكهولم</span>,
  },
};
