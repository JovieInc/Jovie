import '../../../styles/system-b-app.css';
import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import { expect, userEvent, within } from 'storybook/test';
import { JovieAuthValuesProvider } from '@/hooks/useJovieAuth';
import {
  identityMessages,
  playIdentityPreview,
  signupMessages,
} from '@/tests/fixtures/onboarding-profile-preview';
import { OnboardingOverflowMenu, OnboardingShell } from './OnboardingShell';

/**
 * /start gives the shell the full viewport height. The session column is a
 * size container (JOV-7771), so stories render it in a definite-height frame
 * just like the route does.
 */
const withRouteFrame: Decorator = Story => (
  <div className='flex h-dvh flex-col'>
    <Story />
  </div>
);

const meta = {
  title: 'Features/Onboarding/OnboardingShell',
  component: OnboardingShell,
  decorators: [withRouteFrame],
  parameters: {
    layout: 'fullscreen',
    chromatic: { viewports: [390, 1024] },
    docs: {
      description: {
        component:
          'The /start entry shell before and after authentication. A verified account keeps the chat but no longer sees a Sign in menu item.',
      },
    },
  },
  args: {
    sessionLabel: 'story',
    isSignedIn: false,
  },
} satisfies Meta<typeof OnboardingShell>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Visitor: Story = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByTestId('onboarding-start-step-rail')
    ).toBeVisible();
    await userEvent.click(
      canvas.getByRole('button', { name: 'Onboarding options' })
    );
    const body = within(canvasElement.ownerDocument.body);
    await expect(
      body.getByRole('menuitem', { name: 'Sign in' })
    ).toHaveAttribute('href', '/signin');
    await userEvent.keyboard('{Escape}');
    await expect(
      canvas.getByRole('button', { name: 'Onboarding options' })
    ).toHaveFocus();
  },
};

export const SignedIn: Story = {
  args: { isSignedIn: true },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(canvas.queryByRole('link', { name: 'Sign in' })).toBeNull();
  },
};

// Use the live provider with Storybook's signed-out get-session response.
const withSignedOutAuth: Decorator = Story => (
  <JovieAuthValuesProvider>
    <Story />
  </JovieAuthValuesProvider>
);

export const WaitlistSignup: Story = {
  decorators: [withSignedOutAuth],
  args: { initialMessages: signupMessages('waitlist') },
};

export const InstantSignup: Story = {
  ...WaitlistSignup,
  args: { initialMessages: signupMessages('instant_access') },
};

/** An identity-only preview closes back to the same draft. */
export const IdentityPreviewKeepsDraft: Story = {
  args: { initialMessages: identityMessages },
  parameters: {
    chromatic: { viewports: [390] },
    viewport: { defaultViewport: 'mobile1' },
  },
  play: playIdentityPreview,
};

/**
 * `/start?handle=timwhite` for an open name (Pen R6As7U): the draft profile
 * panel is present from the first paint, seeded with the claimed handle.
 */
export const ClaimHandleEntry: Story = {
  args: {
    entryProfile: { status: 'available', handle: 'timwhite' },
  },
  parameters: { chromatic: { viewports: [1440] } },
};

/**
 * A 390x615 phone with 32px root text is 19.2rem tall (JOV-7771). The step
 * rail gives its room back so the whole composer stays on screen.
 */
export const ShortFrameLargeText: Story = {
  decorators: [
    Story => (
      <div className='flex flex-col' style={{ height: '19.2rem' }}>
        <Story />
      </div>
    ),
  ],
  parameters: { chromatic: { viewports: [390] } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    await expect(
      canvas.getByTestId('onboarding-start-step-rail')
    ).not.toBeVisible();
    await expect(
      canvas.getByRole('textbox', { name: /chat message input/i })
    ).toBeVisible();
    await expect(
      canvas.getByRole('button', { name: 'Send message' })
    ).toBeVisible();
  },
};

/** Network-free presentation fixture for keyboard, touch and overflow QA. */
export const OverflowActions: Story = {
  render: () => (
    <div className='flex h-dvh flex-col bg-surface-0 text-primary-token'>
      <div className='flex h-11 justify-end px-4'>
        <OnboardingOverflowMenu isSignedIn={false} onRestart={() => {}} />
      </div>
      <label className='px-4' htmlFor='onboarding-options-draft'>
        Chat message
      </label>
      <input
        id='onboarding-options-draft'
        aria-label='Chat message'
        defaultValue='Keep this draft'
      />
    </div>
  ),
  parameters: { chromatic: { viewports: [390, 768, 1440] } },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const trigger = canvas.getByRole('button', { name: 'Onboarding options' });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    const body = within(canvasElement.ownerDocument.body);
    await expect(
      body.getByRole('menuitem', { name: 'Start over' })
    ).toHaveFocus();
    await userEvent.keyboard('{ArrowDown}');
    await expect(body.getByRole('menuitem', { name: 'Sign in' })).toHaveFocus();
    await userEvent.keyboard('{Escape}');
    await expect(trigger).toHaveFocus();
    await expect(
      canvas.getByRole('textbox', { name: 'Chat message' })
    ).toHaveValue('Keep this draft');
  },
};
