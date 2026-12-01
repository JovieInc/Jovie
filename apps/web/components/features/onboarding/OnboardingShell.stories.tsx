import '../../../styles/system-b-app.css';
import type { Decorator, Meta, StoryObj } from '@storybook/nextjs-vite';
import type { UIMessage } from 'ai';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import { JovieAuthValuesProvider } from '@/hooks/useJovieAuth';
import { ONBOARDING_CONFIRMED_PROFILE_MESSAGES } from '@/lib/screen-cert/onboarding-confirmed-profile';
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

// Storybook has no image-request interceptor for the capture fixture's
// synthetic cover URL. Keep these interactions explicitly identity-only.
const identityMessages = ONBOARDING_CONFIRMED_PROFILE_MESSAGES.map(message => ({
  ...message,
  parts: message.parts.map(part =>
    part.type === 'dynamic-tool' &&
    part.toolName === 'confirmSpotifyArtist' &&
    part.state === 'output-available' &&
    part.output &&
    typeof part.output === 'object'
      ? { ...part, output: { ...part.output, catalog: null } }
      : part
  ),
}));

function signupMessages(kind: 'waitlist' | 'instant_access'): UIMessage[] {
  return [
    ...identityMessages,
    {
      id: 'fixture-kept-handle',
      role: 'user',
      parts: [{ type: 'text', text: 'Keep @timwhite' }],
    },
    {
      id: `fixture-${kind}-signup`,
      role: 'assistant',
      parts: [
        {
          type: 'dynamic-tool',
          toolName: 'checkHandle',
          toolCallId: 'fixture-confirmed-handle',
          state: 'output-available',
          input: { handle: 'timwhite' },
          output: { action: 'handle_confirmed', handle: 'timwhite' },
        },
        {
          type: 'dynamic-tool',
          toolName: 'proposeNextStep',
          toolCallId: 'fixture-signup-decision',
          state: 'output-available',
          input: {},
          output: {
            action: 'propose_next_step',
            decision: { kind, rationale: 'Storybook fixture', score: 0 },
          },
        },
      ],
    },
  ];
}

// The route mounts the live provider; the preview's get-session response is
// signed out. This keeps the real AuthShell enabled without creating a session.
const withSignedOutAuth: Decorator = Story => (
  <JovieAuthValuesProvider>
    <Story />
  </JovieAuthValuesProvider>
);

/** The real signup card shares the transcript height with the docked composer. */
export const WaitlistSignup: Story = {
  decorators: [withSignedOutAuth],
  args: { initialMessages: signupMessages('waitlist') },
  parameters: {
    chromatic: { viewports: [390, 1280] },
  },
};

export const InstantSignup: Story = {
  decorators: [withSignedOutAuth],
  args: { initialMessages: signupMessages('instant_access') },
  parameters: {
    chromatic: { viewports: [390, 1280] },
  },
};

/** An identity-only preview closes back to the same draft. */
export const IdentityPreviewKeepsDraft: Story = {
  args: { initialMessages: identityMessages },
  parameters: {
    chromatic: { viewports: [390] },
    viewport: { defaultViewport: 'mobile1' },
  },
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement);
    const body = within(canvasElement.ownerDocument.body);
    const input = await canvas.findByRole('textbox', {
      name: 'Chat Message Input',
    });
    await userEvent.type(input, 'Keep this draft');
    const trigger = canvas.getByRole('button', {
      name: 'Open Profile Preview',
    });
    trigger.focus();
    await userEvent.keyboard('{Enter}');
    const drawer = await body.findByTestId('onboarding-mobile-profile-preview');
    await waitFor(() =>
      expect(drawer).toHaveAttribute('data-rail-phase', 'open')
    );
    await expect(
      within(drawer).getByText('Tim White', { exact: true })
    ).toBeVisible();
    await expect(
      within(drawer).getByTestId('onboarding-profile-rail-inline')
    ).toHaveAttribute('data-catalog-releases', '0');
    await userEvent.keyboard('{Escape}');
    await waitFor(() => expect(trigger).toHaveFocus());
    await expect(input).toHaveValue('Keep this draft');
    await userEvent.click(trigger);
    await waitFor(() =>
      expect(drawer).toHaveAttribute('data-rail-phase', 'open')
    );
  },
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
