import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { OnboardingIntakeLinkForm } from './OnboardingIntakeLinkForm';

const meta = {
  title: 'Features/Onboarding/OnboardingIntakeLinkForm',
  component: OnboardingIntakeLinkForm,
  parameters: {
    layout: 'centered',
    backgrounds: { default: 'dark' },
  },
  decorators: [
    Story => (
      <div className='w-[22rem] bg-surface-0 p-4 text-primary-token'>
        <p className='text-mid leading-7'>
          To save your request, add the link to your Instagram or TikTok
          profile.
        </p>
        <Story />
      </div>
    ),
  ],
} satisfies Meta<typeof OnboardingIntakeLinkForm>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Default: Story = {};

/** A link outside the Instagram and TikTok allowlist is held with one hint. */
export const ErrorUnsupportedLink: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      canvas.getByLabelText('Profile Link'),
      'https://example.com/me'
    );
    await userEvent.click(canvas.getByRole('button', { name: 'Save Request' }));
    await expect(
      canvas.getByText('Use an Instagram or TikTok profile link.')
    ).toBeInTheDocument();
  },
};

/** A long pasted link stays inside the field. */
export const LongContentLink: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await userEvent.type(
      canvas.getByLabelText('Profile Link'),
      'https://www.instagram.com/theextraordinarilylongartistnamethatkeepsgoing'
    );
  },
};

/** The link box inside a right-to-left page. */
export const RtlLink: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
};
