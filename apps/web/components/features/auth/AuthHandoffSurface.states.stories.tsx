import { Button } from '@jovie/ui';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, screen } from 'storybook/test';
import { AuthHandoffSurface } from './AuthHandoffSurface';

/**
 * State coverage for the auth handoff page; the default look lives in
 * AuthHandoffSurface.stories.tsx.
 */
const meta = {
  title: 'Auth/AuthHandoffSurface States',
  component: AuthHandoffSurface,
  parameters: { layout: 'fullscreen' },
} satisfies Meta<typeof AuthHandoffSurface>;

export default meta;
type Story = StoryObj<typeof meta>;

/** Empty: an announcement-only handoff with no action and no live region. */
export const EmptyNoAction: Story = {
  args: {
    heading: 'Return to Jovie',
    description: '',
  },
  play: async () => {
    await expect(
      screen.queryByRole('button', { name: 'Return to Jovie' })
    ).toBeNull();
  },
};

/** Partial: the live status is present while the action has not rendered. */
export const PartialStatusOnly: Story = {
  args: {
    heading: 'Completing sign-in',
    description: 'Jovie will open your workspace in a moment.',
    announce: true,
  },
  play: async () => {
    await expect(screen.getByText(/in a moment/)).toHaveAttribute(
      'aria-live',
      'polite'
    );
  },
};

const LONG_DESCRIPTION =
  'Your Jovie session is ready. This window will close on its own, but you can also return now and pick up the release you were building, including the announcement copy, the presave link and the creator outreach plan.';

/** Long content: a long description wraps without pushing the action away. */
export const LongContent: Story = {
  args: {
    heading: 'Return to Jovie',
    description: LONG_DESCRIPTION,
    children: (
      <Button variant='primary' size='lg' className='mt-6 w-full'>
        Return to Jovie
      </Button>
    ),
  },
  play: async () => {
    await expect(screen.getByText(LONG_DESCRIPTION)).toBeVisible();
  },
};

/** RTL overflow: Arabic copy keeps the heading and action centred. */
export const RtlOverflow: Story = {
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
  args: {
    heading: 'العودة إلى Jovie',
    description: 'اكتمل تسجيل الدخول. عد إلى Jovie.',
    children: (
      <Button variant='primary' size='lg' className='mt-6 w-full'>
        العودة إلى Jovie
      </Button>
    ),
  },
  play: async () => {
    await expect(
      screen.getByRole('button', { name: 'العودة إلى Jovie' })
    ).toBeVisible();
  },
};
