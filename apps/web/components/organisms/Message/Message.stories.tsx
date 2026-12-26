import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { INTERNAL_DJ_DEMO_PERSONA } from '@/lib/demo-artist';
import { keepEmails } from '@/lib/html/message';
import { Message } from './Message';

const {
  displayName: name,
  handle,
  avatarSrc: avatar,
} = INTERNAL_DJ_DEMO_PERSONA.profile;
const meta = {
  title: 'Organisms/Message',
  component: Message,
  parameters: { layout: 'fullscreen' },
  args: {
    title: 'You’re on the list',
    message: `New music and shows from ${name}`,
    artist: { name, handle, avatar },
    primary: { label: 'Open Page', href: '/' + handle },
  },
} satisfies Meta<typeof Message>;
export default meta;
type Story = StoryObj<typeof meta>;
export const Default: Story = {};
export const Unsubscribe: Story = {
  args: {
    title: 'Stop these emails?',
    primary: { label: 'Unsubscribe', submit: true },
    secondary: { label: keepEmails, href: '/' + handle },
  },
};
export const ErrorState: Story = {
  args: {
    title: 'This link is old',
    message: 'Sign up again for a new one',
    artist: undefined,
    primary: { label: 'Go to What’s New', href: '/changelog' },
  },
};
export const Loading: Story = {
  args: {
    title: 'Checking your payment',
    message: 'This takes a few seconds',
    artist: undefined,
    primary: undefined,
  },
};
