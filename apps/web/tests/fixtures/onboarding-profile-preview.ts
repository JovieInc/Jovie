import type { StoryObj } from '@storybook/nextjs-vite';
import type { UIMessage } from 'ai';
import { expect, userEvent, waitFor, within } from 'storybook/test';
import type { OnboardingProfilePeekStrip } from '@/components/features/onboarding/OnboardingProfilePeekStrip';
import type { OnboardingShell } from '@/components/features/onboarding/OnboardingShell';
import type { OnboardingProfileBuilderState } from '@/components/features/onboarding/onboardingProfileRailState';
import type { WaitlistIntakeChat } from '@/components/features/waitlist/WaitlistIntakeChat';
import { ONBOARDING_CONFIRMED_PROFILE_MESSAGES } from '@/lib/screen-cert/onboarding-confirmed-profile';

// Storybook-only fixture data and interactions. Production renderers do not import this module.
// Storybook has no image-request interceptor for the capture fixture's
// synthetic cover URL. Keep these interactions explicitly identity-only.
export const identityMessages = ONBOARDING_CONFIRMED_PROFILE_MESSAGES.map(
  message => ({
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
  })
);

export const signupMessages = (
  kind: 'waitlist' | 'instant_access'
): UIMessage[] => [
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

export const playIdentityPreview: NonNullable<
  StoryObj<typeof OnboardingShell>['play']
> = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  const body = within(canvasElement.ownerDocument.body);
  const input = await canvas.findByRole('textbox', {
    name: 'Chat Message Input',
  });
  await userEvent.type(input, 'Keep this draft');
  const trigger = canvas.getByRole('button', {
    name: /^Open Profile Preview:/,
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
};

export const playOpenProfileDrawer: NonNullable<
  StoryObj<{ state: OnboardingProfileBuilderState }>['play']
> = async ({ canvasElement, args }) => {
  const document = canvasElement.ownerDocument;
  const drawer = await within(document.body).findByTestId(
    'onboarding-mobile-profile-preview'
  );
  await waitFor(() =>
    expect(drawer).toHaveAttribute('data-rail-phase', 'open')
  );
  await expect(drawer).toHaveTextContent(args.state.artist!.name);
  await expect(drawer.scrollWidth).toBeLessThanOrEqual(drawer.clientWidth + 1);
  await expect(getComputedStyle(drawer).direction).toBe(
    document.documentElement.dir === 'rtl' ? 'rtl' : 'ltr'
  );
};

export const playPendingProfilePreview: NonNullable<
  StoryObj<typeof OnboardingProfilePeekStrip>['play']
> = async ({ canvasElement }) => {
  const trigger = within(canvasElement).getByRole('button', {
    name: /^Open Profile Preview:/,
  });
  await userEvent.click(trigger);
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  await expect(trigger).toHaveAttribute('aria-busy', 'true');
  await expect(trigger).toHaveTextContent('Opening…');
};

export const playOfflineIdentityPreview: NonNullable<
  StoryObj<typeof OnboardingShell>['play']
> = async context => {
  await expect(
    await within(context.canvasElement).findByText(
      /We couldn't save your request\./
    )
  ).toBeVisible();
  await playIdentityPreview(context);
};

export const playReadyToSaveIntake: NonNullable<
  StoryObj<typeof WaitlistIntakeChat>['play']
> = async ({ canvasElement }) => {
  const canvas = within(canvasElement);
  for (const answer of [
    'artist',
    'https://instagram.com/artist',
    null,
    null,
    'A new single rollout',
    'Keeping assets organized',
  ]) {
    if (answer === null) {
      await userEvent.click(canvas.getByRole('button', { name: 'Skip' }));
    } else {
      await userEvent.type(canvas.getByRole('textbox'), answer);
      await userEvent.click(
        canvas.getByRole('button', { name: 'Send answer' })
      );
    }
  }
  const answer = canvas.getByRole('textbox');
  await userEvent.type(answer, 'Reach more listeners');
  const conversation = canvas.getByRole('log', {
    name: 'Access Request Conversation',
  });
  await expect(conversation.scrollHeight).toBeGreaterThan(
    conversation.clientHeight
  );
  for (const element of [
    canvas.getByRole('heading', { name: 'Request Access' }),
    answer,
    canvas.getByRole('button', { name: 'Save request' }),
  ]) {
    const bounds = element.getBoundingClientRect();
    await expect(bounds.top).toBeGreaterThanOrEqual(0);
    await expect(bounds.bottom).toBeLessThanOrEqual(window.innerHeight);
  }
};
