import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { fn } from 'storybook/test';
import { CardFailureNotice } from './CardFailure';

const meta = {
  title: 'Organisms/CardFailure',
  component: CardFailureNotice,
  args: { onClick: fn() },
  decorators: [
    Story => (
      <div className='mx-auto max-w-2xl'>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof CardFailureNotice>;

export default meta;
export const CardFailed: StoryObj<typeof meta> = {};
export const RightToLeft: StoryObj<typeof meta> = {
  decorators: [
    Story => (
      <div dir='rtl'>
        <Story />
      </div>
    ),
  ],
};

export const Loading: StoryObj<typeof meta> = { args: { pending: true } };
export const ErrorOpeningPortal: StoryObj<typeof meta> = {
  args: { error: true },
};
export const Offline: StoryObj<typeof meta> = { args: { error: true } };
export const LongContent: StoryObj<typeof meta> = {
  decorators: [
    Story => (
      <div className='max-w-72'>
        <Story />
      </div>
    ),
  ],
};
