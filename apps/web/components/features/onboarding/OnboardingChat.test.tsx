import { TooltipProvider } from '@jovie/ui/atoms/tooltip';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  render as rtlRender,
  screen,
  waitFor,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UIMessage } from 'ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  createHomepageIntent,
  HOMEPAGE_ACTIVE_INTENT_KEY,
  HOMEPAGE_INTENTS_KEY,
  persistHomepageIntent,
  readHomepageIntent,
} from '@/components/homepage/intent-store';
import { expectNoA11yViolations } from '@/tests/utils/a11y';

// A blank /start opens the "Who are you?" step (JOV-17962). Composer
// mechanics are exercised on the handle-entry composer, which keeps it.
const COMPOSER_ENTRY = { status: 'available', handle: 'test-handle' } as const;

import { OnboardingChat } from './OnboardingChat'; // ONB-76/78/80 CTA: OnboardingChat.auth-cta.test.tsx

const chat = vi.hoisted(() => ({
  messages: [] as UIMessage[],
  status: 'ready' as 'ready' | 'submitted' | 'streaming',
  sendMessage: vi.fn(),
  setMessages: vi.fn(),
  stop: vi.fn(),
  onError: undefined as undefined | ((error: Error) => void),
}));

// Transport stand-in only; ONB-74/78/80 auth+enrichment CTA: OnboardingChat.auth-cta.test.tsx.
vi.mock('next/dynamic', async () => {
  const { default: dynamic } = await import('next/dist/shared/lib/app-dynamic');
  return { default: dynamic };
});

vi.mock('ai', async importOriginal => ({
  ...(await importOriginal<typeof import('ai')>()),
  DefaultChatTransport: class DefaultChatTransport {
    constructor(readonly options: unknown) {}
  },
}));

vi.mock('@ai-sdk/react', () => ({
  useChat: (options: {
    messages?: UIMessage[];
    onError?: (error: Error) => void;
  }) => {
    chat.onError = options.onError;
    return {
      messages: options.messages?.length ? options.messages : chat.messages,
      sendMessage: chat.sendMessage,
      setMessages: chat.setMessages,
      status: chat.status,
      stop: chat.stop,
    };
  },
}));

vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('@/lib/flags/client', () => ({ useAppFlag: () => false }));

// ONB-27: OnboardingChat re-pins via pinTranscriptToLatest so AuthShell h1
// clears the chat top-fade. Spy the deep import without replacing stick-to-bottom.
const pinTranscript = vi.hoisted(() => ({
  pinTranscriptToLatest: vi.fn(),
}));
vi.mock('@/components/jovie/hooks/useStickToBottom', async importOriginal => {
  const actual =
    await importOriginal<
      typeof import('@/components/jovie/hooks/useStickToBottom')
    >();
  pinTranscript.pinTranscriptToLatest.mockImplementation(
    actual.pinTranscriptToLatest
  );
  return {
    ...actual,
    pinTranscriptToLatest: pinTranscript.pinTranscriptToLatest,
  };
});

// The composer reads releases and renders tooltips, as it does inside the app.
function render(ui: React.ReactElement) {
  const client = new QueryClient({
    defaultOptions: { queries: { retry: false } },
  });
  return rtlRender(ui, {
    wrapper: ({ children }) => (
      <QueryClientProvider client={client}>
        <TooltipProvider>{children}</TooltipProvider>
      </QueryClientProvider>
    ),
  });
}

const text = (id: string, role: 'user' | 'assistant', value: string) =>
  ({ id, role, parts: [{ type: 'text', text: value }] }) as UIMessage;

const verified = {
  turnstileToken: 'turnstile-token',
  turnstileStatus: 'verified',
} as const;

async function sendAndFail(error: Error) {
  const user = userEvent.setup();
  const view = render(
    <OnboardingChat {...verified} entryProfile={COMPOSER_ENTRY} />
  );
  const composer = await screen.findByRole('textbox');
  await user.clear(composer);
  await user.type(composer, 'I want to claim jov.ie/timwhite');
  await user.keyboard('{Enter}');
  await waitFor(() => expect(chat.sendMessage).toHaveBeenCalledTimes(1));
  act(() => chat.onError?.(error));
  return view;
}

describe('OnboardingChat states', () => {
  beforeEach(() => {
    chat.messages = [];
    chat.status = 'ready';
    chat.sendMessage.mockClear();
    chat.setMessages.mockClear();
    chat.onError = undefined;
  });

  it('opens a blank visit on the Who are you? step, not a chat', async () => {
    const { container } = render(
      <OnboardingChat requiresTurnstile={false} turnstileToken={null} />
    );

    const step = await screen.findByTestId('onboarding-who-step');
    expect(
      screen.getByRole('combobox', { name: 'Who are you?' })
    ).toBeEnabled();
    expect(step).toContainElement(
      screen.getByRole('button', { name: 'Not listed? Start from scratch' })
    );
    // JOV-17962: one thing per page. No composer, chips or chat rows.
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByTestId('onboarding-starter-suggestion')).toBeNull();
    expect(screen.queryByTestId('onboarding-speaker-row')).toBeNull();
    await expectNoA11yViolations(container);
  });

  it('keeps the typed name when starting without a listed artist', async () => {
    const user = userEvent.setup();
    render(<OnboardingChat {...verified} />);
    const input = await screen.findByRole('combobox', { name: 'Who are you?' });
    await user.type(input, 'Nora Vale');
    await user.click(screen.getByTestId('onboarding-who-scratch'));
    expect(chat.sendMessage).toHaveBeenCalledExactlyOnceWith({
      text: 'Continue Without Spotify',
      metadata: {
        onboardingEvent: 'artist_none_of_these',
        scratchName: 'Nora Vale',
      },
    });
  });

  it('replaces a confirmed waitlist turn with Save, without a transcript or optional fields', async () => {
    await import('./ChatProposeNextStepCard');
    chat.messages = [
      text('user', 'user', 'Nora Vale'),
      {
        id: 'terminal',
        role: 'assistant',
        parts: [
          { type: 'text', text: 'Save your spot.' },
          {
            type: 'tool-proposeNextStep',
            toolCallId: 'proposal',
            state: 'output-available',
            input: {},
            output: {
              action: 'propose_next_step',
              claimHandle: 'noravale',
              decision: { kind: 'waitlist', score: 1, rationale: 'request' },
            },
          },
        ],
      },
    ];
    const { container } = render(<OnboardingChat {...verified} />);
    expect(
      await screen.findByRole('heading', { name: 'Save your page' })
    ).toBeVisible();
    expect(container).not.toHaveTextContent(
      /Save your spot|Instagram|TikTok|Audience|Reserve @/i
    );
    expect(screen.queryByTestId('onboarding-composer-dock')).toBeNull();
    expect(
      screen.queryByRole('region', { name: 'Onboarding Conversation' })
    ).toBeNull();
  });

  it('gives a proposed address its own page, not a chat card', async () => {
    chat.messages = [
      text('u1', 'user', 'Ivo Lindqvist'),
      {
        id: 'a1',
        role: 'assistant',
        parts: [
          {
            type: 'tool-checkHandle',
            toolCallId: 'handle',
            state: 'output-available',
            input: {},
            output: { action: 'check_handle', handle: 'ivolindqvist' },
          },
        ],
      } as UIMessage,
    ];
    render(<OnboardingChat {...verified} />);

    expect(
      await screen.findByRole('textbox', { name: 'Your Address' })
    ).toHaveValue('ivolindqvist');
    expect(screen.getAllByRole('textbox')).toHaveLength(1);
    expect(screen.queryByTestId('onboarding-speaker-row')).toBeNull();
  });

  it('restores a real stored intent through the golden path and auto-sends it', async () => {
    // Real intent: created and persisted through the production store — the
    // exact write the homepage performs. Nothing is mocked or injected into
    // the composer; this covers the /start side of the golden path (restore
    // → composer → auto-send → consume).
    const intent = createHomepageIntent({
      finalPrompt: 'Plan a release for my new EP',
      pillId: 'plan_a_release',
      pillLabel: 'Plan A Release',
      insertedPrompt: 'Plan a release for ',
    });
    persistHomepageIntent(intent);

    render(<OnboardingChat {...verified} intentId={intent.id} />);

    // The restored intent auto-sends through the real submit path. (The
    // prompt_handoff empty intro is transient — once the starter send fires,
    // the view swaps to the transcript — so the send itself is the proof.)
    await waitFor(() => expect(chat.sendMessage).toHaveBeenCalledTimes(1));
    expect(chat.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'Plan a release for my new EP' })
    );

    // Consumption is part of the one-shot contract: the intent is deleted
    // from the store and the per-tab active pointer is cleared after render.
    expect(readHomepageIntent(intent.id)).toBeNull();
    expect(
      globalThis.sessionStorage.getItem(HOMEPAGE_ACTIVE_INTENT_KEY)
    ).toBeNull();
  });

  it('lands on step 1 when the intent id holds no stored intent', async () => {
    render(
      <OnboardingChat
        {...verified}
        intentId='11111111-1111-4111-8111-111111111111'
      />
    );

    expect(await screen.findByTestId('onboarding-who-step')).toBeVisible();
    expect(
      screen.getByRole('combobox', { name: 'Who are you?' })
    ).toBeEnabled();
    expect(chat.sendMessage).not.toHaveBeenCalled();
  });

  it('lands on step 1 when the stored intent expired', async () => {
    const intent = createHomepageIntent({
      finalPrompt: 'Generate album art for my single',
      pillId: 'generate_album_art',
      pillLabel: 'Generate Album Art',
      insertedPrompt: 'Generate album art for ',
    });
    persistHomepageIntent(intent);
    // Simulate TTL passage by expiring the stored intent in place — the
    // expiry is the only field the 30-minute read gate checks.
    const raw = globalThis.localStorage.getItem(HOMEPAGE_INTENTS_KEY);
    expect(raw).not.toBeNull();
    const map = JSON.parse(raw!) as Record<string, { expiresAt: number }>;
    map[intent.id].expiresAt = Date.now() - 1;
    globalThis.localStorage.setItem(HOMEPAGE_INTENTS_KEY, JSON.stringify(map));

    render(<OnboardingChat {...verified} intentId={intent.id} />);

    expect(await screen.findByTestId('onboarding-who-step')).toBeVisible();
    expect(chat.sendMessage).not.toHaveBeenCalled();
  });

  // The transcript scroll area is the scrollable region (axe
  // scrollable-region-focusable): it carries a region label and a keyboard
  // entry point.
  it('gives the transcript scroll region keyboard access', async () => {
    const { container } = render(
      <OnboardingChat {...verified} entryProfile={COMPOSER_ENTRY} />
    );

    const scrollRegion = await screen.findByRole('region', {
      name: 'Onboarding Conversation',
    });
    expect(scrollRegion).toHaveAttribute('tabindex', '0');
    await expectNoA11yViolations(container);
  });

  it('shows the thinking row while the first reply is pending', async () => {
    chat.status = 'submitted';
    const { container } = render(
      <OnboardingChat
        {...verified}
        initialMessages={[text('u1', 'user', 'I want to claim jov.ie/tim')]}
      />
    );

    expect(
      await screen.findByText('I want to claim jov.ie/tim')
    ).toBeInTheDocument();
    // The thinking placeholder opens the pending agent turn.
    expect(screen.getByTestId('onboarding-speaker-row')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('keeps the failed message in the composer with a retry after a server error', async () => {
    const { container } = await sendAndFail(
      new Error('{"error":"boom","errorCode":"INTERNAL_ERROR"}')
    );

    expect(await screen.findByRole('alert')).toHaveTextContent(
      /temporarily unavailable/i
    );
    expect(screen.getByRole('textbox')).toHaveValue(
      'I want to claim jov.ie/timwhite'
    );
    await expectNoA11yViolations(container);

    await userEvent.click(
      screen.getByRole('button', { name: 'Retry message' })
    );
    expect(chat.sendMessage).toHaveBeenLastCalledWith({
      text: 'I want to claim jov.ie/timwhite',
    });
  });

  it('says the chat service is unreachable when the network drops', async () => {
    const { container } = await sendAndFail(new TypeError('Failed to fetch'));

    expect(
      await screen.findByText('Jovie could not reach the chat service.')
    ).toBeInTheDocument();
    expect(screen.getByRole('textbox')).toHaveValue(
      'I want to claim jov.ie/timwhite'
    );
    await expectNoA11yViolations(container);
  });

  it('asks for the security check again when the server rejects the token', async () => {
    const { container } = await sendAndFail(
      new Error('{"error":"Forbidden","errorCode":"TURNSTILE_REQUIRED"}')
    );

    expect(await screen.findByText('One quick check')).toBeInTheDocument();
    expect(screen.getByText(/your draft is still here/i)).toBeInTheDocument();
    expect(
      screen.getByRole('button', { name: 'Try Security Check Again' })
    ).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('restores the locked handle when the saved claim began with another handle', async () => {
    const { container } = render(
      <OnboardingChat
        {...verified}
        initialMessages={[
          text('u1', 'user', 'I want to claim jov.ie/homepage'),
          {
            id: 'a1',
            role: 'assistant',
            parts: [
              { type: 'text', text: 'That name is open. What do you release?' },
              {
                type: 'dynamic-tool',
                toolName: 'checkHandle',
                toolCallId: 'confirmed-handle',
                state: 'output-available',
                input: { handle: 'timwhite' },
                output: { action: 'handle_confirmed', handle: 'timwhite' },
              },
            ],
          },
        ]}
      />
    );

    // The thread remounts its rows once the initial messages settle, so read
    // the live container rather than holding the first node found.
    await waitFor(() =>
      expect(container).toHaveTextContent(
        'That name is open. What do you release?'
      )
    );
    expect(container).toHaveTextContent('I want to claim jov.ie/homepage');
    const confirmed = await screen.findByText('Handle confirmed');
    expect(confirmed.closest('[role="status"]')).toHaveTextContent('@timwhite');
    await expectNoA11yViolations(container);
  });

  it('keeps every turn of a long conversation', async () => {
    const turns = Array.from({ length: 6 }, (_, i) => [
      text(
        `u${i}`,
        'user',
        `Question ${i + 1}: ${'about my release '.repeat(8)}`
      ),
      text(
        `a${i}`,
        'assistant',
        `Answer ${i + 1}: ${'here is the next step '.repeat(10)}`
      ),
    ]).flat();
    const { container } = render(
      <OnboardingChat {...verified} initialMessages={turns} />
    );

    await waitFor(() => expect(container).toHaveTextContent('Answer 6:'));
    expect(container).toHaveTextContent('Question 1:');
    // One speaker row per agent turn; the composer docks below the thread.
    expect(screen.getAllByTestId('onboarding-speaker-row')).toHaveLength(6);
    expect(screen.getByTestId('onboarding-composer-dock')).toBeInTheDocument();
    await expectNoA11yViolations(container);
  });

  it('renders step 1 inside a right-to-left page', async () => {
    const { container } = render(
      <div dir='rtl' lang='ar'>
        <OnboardingChat {...verified} />
      </div>
    );

    expect(
      await screen.findByRole('region', { name: 'Set Up Your Page' })
    ).toBeInTheDocument();
    expect(
      screen.getByRole('combobox', { name: 'Who are you?' })
    ).toHaveAttribute('dir', 'auto');
    await expectNoA11yViolations(container);
  });

  it('auto-sends an arriving starterHandoff prompt when landing from / -> /start', async () => {
    const { rerender } = render(<OnboardingChat {...verified} />);
    await screen.findByRole('combobox', { name: 'Who are you?' });
    expect(chat.sendMessage).not.toHaveBeenCalled();

    rerender(
      <OnboardingChat
        {...verified}
        starterHandoff={{
          kind: 'prompt',
          prompt: 'I want to claim jov.ie/neonpulse.',
        }}
      />
    );

    await waitFor(() =>
      expect(chat.sendMessage).toHaveBeenCalledExactlyOnceWith({
        text: 'I want to claim jov.ie/neonpulse.',
      })
    );
  });

  it('re-pins through pinTranscriptToLatest once the composer docks (ONB-27)', async () => {
    pinTranscript.pinTranscriptToLatest.mockClear();
    const turns = [
      text('u0', 'user', 'First question about my release'),
      text('a0', 'assistant', 'First answer with the next step'),
      text('u1', 'user', 'Second question about timing'),
      text('a1', 'assistant', 'Second answer about the schedule'),
    ];
    render(<OnboardingChat {...verified} initialMessages={turns} />);

    await waitFor(() =>
      expect(screen.getByTestId('onboarding-composer-dock')).toBeInTheDocument()
    );
    await waitFor(() =>
      expect(pinTranscript.pinTranscriptToLatest).toHaveBeenCalled()
    );
  });
});
