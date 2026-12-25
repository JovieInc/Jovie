import { TooltipProvider } from '@jovie/ui/atoms/tooltip';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { render as rtlRender, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import type { UIMessage } from 'ai';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  resetOnboardingAuthCtaListenersForTests,
  subscribeOnboardingAuthCta,
} from '@/lib/auth/onboarding-auth-cta-bridge';
import {
  resetOnboardingEnrichmentCtaListenersForTests,
  subscribeOnboardingEnrichmentCta,
} from '@/lib/onboarding/onboarding-enrichment-cta-bridge';
import { OnboardingChat } from './OnboardingChat';

// A blank /start opens the "Who are you?" step (JOV-17962). Composer
// mechanics are exercised on the handle-entry composer, which keeps it.
const COMPOSER_ENTRY = { status: 'available', handle: 'test-handle' } as const;

const chat = vi.hoisted(() => ({
  messages: [] as UIMessage[],
  status: 'ready' as 'ready' | 'submitted' | 'streaming',
  sendMessage: vi.fn(),
  setMessages: vi.fn(),
  stop: vi.fn(),
}));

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
  useChat: (options: { messages?: UIMessage[] }) => ({
    messages: options.messages?.length ? options.messages : chat.messages,
    sendMessage: chat.sendMessage,
    setMessages: chat.setMessages,
    status: chat.status,
    stop: chat.stop,
  }),
}));

vi.mock('@/lib/analytics', () => ({ track: vi.fn() }));
vi.mock('@/lib/flags/client', () => ({ useAppFlag: () => false }));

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

const verified = {
  turnstileToken: 'turnstile-token',
  turnstileStatus: 'verified',
  entryProfile: COMPOSER_ENTRY,
} as const;

describe('OnboardingChat auth CTA (ONB-74/76)', () => {
  beforeEach(() => {
    chat.messages = [];
    chat.status = 'ready';
    chat.sendMessage.mockClear();
    resetOnboardingAuthCtaListenersForTests();
    resetOnboardingEnrichmentCtaListenersForTests();
  });

  it('sends the first message with the challenge unavailable in scripted mode', async () => {
    const user = userEvent.setup();
    const onTurnstileRequired = vi.fn();
    render(
      <OnboardingChat
        entryProfile={COMPOSER_ENTRY}
        requiresTurnstile={false}
        turnstileToken={null}
        turnstileStatus='loading'
        onTurnstileRequired={onTurnstileRequired}
      />
    );

    const composer = await screen.findByRole('textbox');

    await user.clear(composer);
    await user.type(composer, 'hello{Enter}');

    expect(chat.sendMessage).toHaveBeenCalledOnce();
    expect(chat.sendMessage).toHaveBeenCalledWith(
      expect.objectContaining({ text: 'hello' })
    );
    expect(onTurnstileRequired).not.toHaveBeenCalled();
    expect(
      screen.queryByText('One quick check before we send')
    ).not.toBeInTheDocument();
  });

  it('routes auth-step CTA free-text to the AuthShell bridge instead of chat', async () => {
    const handled = vi.fn(() => true);
    const unsubscribe = subscribeOnboardingAuthCta(handled);
    const anchor = document.createElement('div');
    anchor.setAttribute('data-onboarding-auth-anchor', '');
    document.body.appendChild(anchor);

    try {
      const user = userEvent.setup();
      render(<OnboardingChat {...verified} />);
      const composer = await screen.findByRole('textbox');
      await user.clear(composer);
      await user.type(composer, 'continue with google');
      await user.keyboard('{Enter}');

      expect(handled).toHaveBeenCalledWith({
        kind: 'oauth',
        provider: 'google',
      });
      expect(chat.sendMessage).not.toHaveBeenCalled();
      expect(composer).toHaveValue('');
    } finally {
      unsubscribe();
      resetOnboardingAuthCtaListenersForTests();
      anchor.remove();
    }
  });

  it('routes send-code and save-spot free-text to the bridge (ONB-76)', async () => {
    const handled = vi.fn(() => true);
    const unsubscribe = subscribeOnboardingAuthCta(handled);
    const anchor = document.createElement('div');
    anchor.setAttribute('data-onboarding-auth-anchor', '');
    document.body.appendChild(anchor);

    try {
      const user = userEvent.setup();
      render(<OnboardingChat {...verified} />);
      const composer = await screen.findByRole('textbox');
      await user.clear(composer);
      await user.type(composer, 'send sign-in code');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({ kind: 'send-code' });
      expect(chat.sendMessage).not.toHaveBeenCalled();

      await user.type(composer, 'save my spot');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({ kind: 'send-code' });
      expect(chat.sendMessage).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      resetOnboardingAuthCtaListenersForTests();
      anchor.remove();
    }
  });

  it('routes Reserve @handle and already-have-account free-text (ONB-82)', async () => {
    const handled = vi.fn(() => true);
    const unsubscribe = subscribeOnboardingAuthCta(handled);
    const anchor = document.createElement('div');
    anchor.setAttribute('data-onboarding-auth-anchor', '');
    document.body.appendChild(anchor);

    try {
      const user = userEvent.setup();
      render(<OnboardingChat {...verified} />);
      const composer = await screen.findByRole('textbox');
      await user.clear(composer);

      await user.type(composer, 'reserve @daftpunk');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({ kind: 'send-code' });
      expect(chat.sendMessage).not.toHaveBeenCalled();

      await user.type(composer, 'reserve this name');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({ kind: 'send-code' });
      expect(chat.sendMessage).not.toHaveBeenCalled();

      await user.type(composer, 'I already have an account');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({ kind: 'sign-in' });
      expect(chat.sendMessage).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      resetOnboardingAuthCtaListenersForTests();
      anchor.remove();
    }
  });

  it('routes hold-my-name free-text to send-code (ONB-84)', async () => {
    const handled = vi.fn(() => true);
    const unsubscribe = subscribeOnboardingAuthCta(handled);
    const anchor = document.createElement('div');
    anchor.setAttribute('data-onboarding-auth-anchor', '');
    document.body.appendChild(anchor);

    try {
      const user = userEvent.setup();
      render(<OnboardingChat {...verified} />);
      const composer = await screen.findByRole('textbox');
      await user.clear(composer);

      await user.type(composer, 'hold my name');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({ kind: 'send-code' });
      expect(chat.sendMessage).not.toHaveBeenCalled();

      await user.type(composer, 'hold this handle');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({ kind: 'send-code' });
      expect(chat.sendMessage).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      resetOnboardingAuthCtaListenersForTests();
      anchor.remove();
    }
  });

  it('routes waitlist/receipt status free-text to send-code (ONB-86)', async () => {
    const handled = vi.fn(() => true);
    const unsubscribe = subscribeOnboardingAuthCta(handled);
    const anchor = document.createElement('div');
    anchor.setAttribute('data-onboarding-auth-anchor', '');
    document.body.appendChild(anchor);

    try {
      const user = userEvent.setup();
      render(<OnboardingChat {...verified} />);
      const composer = await screen.findByRole('textbox');
      await user.clear(composer);

      await user.type(composer, 'is my name reserved');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({ kind: 'send-code' });
      expect(chat.sendMessage).not.toHaveBeenCalled();

      await user.type(composer, 'am I on the waitlist');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({ kind: 'send-code' });
      expect(chat.sendMessage).not.toHaveBeenCalled();

      await user.type(composer, 'where is my receipt');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({ kind: 'send-code' });
      expect(chat.sendMessage).not.toHaveBeenCalled();

      await user.type(composer, 'lock this name');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({ kind: 'send-code' });
      expect(chat.sendMessage).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      resetOnboardingAuthCtaListenersForTests();
      anchor.remove();
    }
  });

  it('routes spot/reservation confirm free-text to send-code (ONB-88)', async () => {
    const handled = vi.fn(() => true);
    const unsubscribe = subscribeOnboardingAuthCta(handled);
    const anchor = document.createElement('div');
    anchor.setAttribute('data-onboarding-auth-anchor', '');
    document.body.appendChild(anchor);

    try {
      const user = userEvent.setup();
      render(<OnboardingChat {...verified} />);
      const composer = await screen.findByRole('textbox');
      await user.clear(composer);

      await user.type(composer, 'do I have a spot');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({ kind: 'send-code' });
      expect(chat.sendMessage).not.toHaveBeenCalled();

      await user.type(composer, 'confirm my reservation');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({ kind: 'send-code' });
      expect(chat.sendMessage).not.toHaveBeenCalled();

      await user.type(composer, 'when do I get access');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({ kind: 'send-code' });
      expect(chat.sendMessage).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      resetOnboardingAuthCtaListenersForTests();
      anchor.remove();
    }
  });

  it('routes am-I-confirmed free-text to send-code (ONB-90)', async () => {
    const handled = vi.fn(() => true);
    const unsubscribe = subscribeOnboardingAuthCta(handled);
    const anchor = document.createElement('div');
    anchor.setAttribute('data-onboarding-auth-anchor', '');
    document.body.appendChild(anchor);

    try {
      const user = userEvent.setup();
      render(<OnboardingChat {...verified} />);
      const composer = await screen.findByRole('textbox');
      await user.clear(composer);

      await user.type(composer, 'am I confirmed');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({ kind: 'send-code' });
      expect(chat.sendMessage).not.toHaveBeenCalled();

      await user.type(composer, 'did my reservation go through');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({ kind: 'send-code' });
      expect(chat.sendMessage).not.toHaveBeenCalled();

      await user.type(composer, 'is this locked in');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({ kind: 'send-code' });
      expect(chat.sendMessage).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      resetOnboardingAuthCtaListenersForTests();
      anchor.remove();
    }
  });

  it('routes publish and readiness questions to Send only while auth is visible', async () => {
    const handled = vi.fn(() => true);
    const unsubscribe = subscribeOnboardingAuthCta(handled);
    const anchor = document.createElement('div');
    anchor.setAttribute('data-onboarding-auth-anchor', '');

    try {
      const user = userEvent.setup();
      render(<OnboardingChat {...verified} />);
      const composer = await screen.findByRole('textbox');
      await user.clear(composer);

      document.body.appendChild(anchor);
      for (const text of [
        'can I publish now',
        'when will this go live',
        'is my spot ready',
      ]) {
        handled.mockClear();
        await user.type(composer, text);
        await user.keyboard('{Enter}');
        expect(handled).toHaveBeenCalledExactlyOnceWith({ kind: 'send-code' });
        expect(chat.sendMessage).not.toHaveBeenCalled();
        expect(composer).toHaveValue('');
      }

      anchor.remove();
      handled.mockClear();
      await user.type(composer, 'can I publish now');
      await user.keyboard('{Enter}');
      expect(chat.sendMessage).toHaveBeenCalledWith({
        text: 'can I publish now',
      });
      expect(handled).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      anchor.remove();
    }
  });

  it('routes Instagram/TikTok expand free-text to enrichment bridge (ONB-78)', async () => {
    const handled = vi.fn(() => true);
    const unsubscribe = subscribeOnboardingEnrichmentCta(handled);
    const anchor = document.createElement('div');
    anchor.setAttribute('data-onboarding-auth-anchor', '');
    document.body.appendChild(anchor);

    try {
      const user = userEvent.setup();
      render(<OnboardingChat {...verified} />);
      const composer = await screen.findByRole('textbox');
      await user.clear(composer);
      await user.type(composer, 'add instagram');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({
        kind: 'platform',
        platform: 'instagram',
      });
      expect(chat.sendMessage).not.toHaveBeenCalled();

      await user.type(composer, 'Add Instagram / TikTok');
      await user.keyboard('{Enter}');
      expect(handled).toHaveBeenCalledWith({ kind: 'open-social' });
      expect(chat.sendMessage).not.toHaveBeenCalled();
    } finally {
      unsubscribe();
      resetOnboardingEnrichmentCtaListenersForTests();
      anchor.remove();
    }
  });
});
