import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { TooltipProvider } from '@jovie/ui';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  act,
  fireEvent,
  screen,
  waitFor,
  within,
} from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { type ComponentProps, type ReactNode, useState } from 'react';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';

const desktopAuth = vi.hoisted(() => ({ isLoaded: true, isSignedIn: false }));
vi.mock('@/hooks/useJovieAuth', async importOriginal => ({
  ...(await importOriginal<typeof import('@/hooks/useJovieAuth')>()),
  useJovieAuth: () => desktopAuth,
}));

function readSource(path: string): string {
  return readFileSync(resolve(process.cwd(), path), 'utf8');
}

import {
  ComposerFocusProvider,
  useComposerFocus,
} from '@/components/features/chat/Composer';
import { ChatInput } from '@/components/jovie/components/ChatInput';
import * as largeTextPaste from '@/lib/chat/large-text-paste';
import { serializedDeclaration } from '@/tests/utils/css-declaration';
import { fastRender } from '@/tests/utils/fast-render';

function withProviders(ui: ReactNode) {
  const client = new QueryClient({
    defaultOptions: {
      queries: { retry: false, gcTime: 0 },
      mutations: { retry: false },
    },
  });
  return (
    <QueryClientProvider client={client}>
      <TooltipProvider>{ui}</TooltipProvider>
    </QueryClientProvider>
  );
}

vi.mock('motion/react', () => ({
  motion: {
    div: ({
      children,
      initial: _initial,
      animate: _animate,
      layoutId: _layoutId,
      transition: _transition,
      ...props
    }: ComponentProps<'div'> & {
      initial?: unknown;
      animate?: unknown;
      layoutId?: unknown;
      transition?: unknown;
    }) => <div {...props}>{children}</div>,
    textarea: ({
      children,
      initial: _initial,
      animate: _animate,
      transition: _transition,
      ...props
    }: ComponentProps<'textarea'> & {
      initial?: unknown;
      animate?: unknown;
      transition?: unknown;
    }) => <textarea {...props}>{children}</textarea>,
    span: ({
      children,
      initial: _initial,
      animate: _animate,
      exit: _exit,
      transition: _transition,
      ...props
    }: ComponentProps<'span'> & {
      initial?: unknown;
      animate?: unknown;
      exit?: unknown;
      transition?: unknown;
    }) => <span {...props}>{children}</span>,
    output: ({
      children,
      initial: _initial,
      animate: _animate,
      exit: _exit,
      transition: _transition,
      ...props
    }: ComponentProps<'output'> & {
      initial?: unknown;
      animate?: unknown;
      exit?: unknown;
      transition?: unknown;
    }) => <output {...props}>{children}</output>,
  },
  AnimatePresence: ({ children }: { children: ReactNode }) => <>{children}</>,
  useReducedMotion: () => false,
}));

class MockSpeechRecognition extends EventTarget {
  static instances: MockSpeechRecognition[] = [];

  continuous = false;
  interimResults = false;
  lang = '';
  onresult: ((event: Event) => void) | null = null;
  onend: (() => void) | null = null;
  onerror: ((event: Event) => void) | null = null;
  start = vi.fn();
  stop = vi.fn();
  abort = vi.fn();

  constructor() {
    super();
    MockSpeechRecognition.instances.push(this);
  }
}

function speechResultEvent(transcript: string): Event {
  const alternative = { transcript, confidence: 1 };
  return {
    results: [
      {
        0: alternative,
        length: 1,
        item: () => alternative,
      },
    ],
  } as unknown as Event;
}

function installMockSpeechRecognition() {
  Object.defineProperty(window, 'SpeechRecognition', {
    configurable: true,
    value: MockSpeechRecognition,
  });
}

function removeMockSpeechRecognition() {
  MockSpeechRecognition.instances = [];
  Reflect.deleteProperty(window, 'SpeechRecognition');
  Reflect.deleteProperty(window, 'webkitSpeechRecognition');
}

function setElectronAPI(api: object) {
  Object.defineProperty(window, 'electronAPI', {
    configurable: true,
    writable: true,
    value: api,
  });
}

function removeElectronAPI() {
  Reflect.deleteProperty(window, 'electronAPI');
  delete document.documentElement.dataset.desktopRuntime;
}

function ControlledChatInputHarness({
  onSubmit = vi.fn(),
}: {
  onSubmit?: () => void;
} = {}) {
  const [value, setValue] = useState('');

  return (
    <ChatInput
      value={value}
      onChange={setValue}
      onSubmit={onSubmit}
      isLoading={false}
      isSubmitting={false}
    />
  );
}

afterEach(() => {
  removeMockSpeechRecognition();
  removeElectronAPI();
  desktopAuth.isSignedIn = false;
});

describe('ChatInput', () => {
  const baseProps = {
    value: 'Hello there',
    onChange: vi.fn(),
    onSubmit: vi.fn(),
    isLoading: false,
    isSubmitting: false,
  };

  it.each(['', 'I want to claim jov.ie/sam.'])(
    'includes the draft and send action in server HTML before hydration (%s)',
    value => {
      const serverDocument = document.createElement('div');
      serverDocument.innerHTML = renderToString(
        withProviders(
          <ChatInput {...baseProps} value={value} dictationEnabled={false} />
        )
      );
      const server = within(serverDocument);
      expect(server.getByTestId('chat-composer-surface')).not.toHaveAttribute(
        'data-interactive-ready'
      );
      expect(
        server.getByRole('textbox', { name: /chat message input/i })
      ).toHaveValue(value);
      const send = server.getByRole('button', {
        name: 'Send message',
      });
      if (value) expect(send).toBeEnabled();
      else expect(send).toBeDisabled();
    }
  );

  it('certifies only the opted-in loaded authenticated composer and observes focus passively', async () => {
    const frames = new Map<number, FrameRequestCallback>();
    let next = 0;
    const raf = vi
      .spyOn(globalThis, 'requestAnimationFrame')
      .mockImplementation(callback => {
        frames.set(++next, callback);
        return next;
      });
    const cancel = vi
      .spyOn(globalThis, 'cancelAnimationFrame')
      .mockImplementation(id => {
        frames.delete(id);
      });
    const rect = vi
      .spyOn(HTMLTextAreaElement.prototype, 'getBoundingClientRect')
      .mockReturnValue(new DOMRect(0, 0, 300, 40));
    const visible = vi
      .spyOn(document, 'visibilityState', 'get')
      .mockReturnValue('visible');
    const focus = vi.spyOn(document, 'hasFocus').mockReturnValue(true);
    const notifyComposerReadiness = vi.fn().mockResolvedValue(true);
    setElectronAPI({ notifyComposerReadiness });
    desktopAuth.isSignedIn = true;
    const flush = async () => {
      await act(async () => {
        for (let i = 0; i < 2; i += 1) {
          const callbacks = [...frames.values()];
          frames.clear();
          for (const callback of callbacks) callback(performance.now());
          await Promise.resolve();
        }
      });
    };
    const view = fastRender(
      withProviders(
        <ChatInput {...baseProps} desktopConversationReady={false} />
      )
    );
    try {
      await flush();
      expect(notifyComposerReadiness).not.toHaveBeenCalled();
      view.rerender(
        withProviders(<ChatInput {...baseProps} desktopConversationReady />)
      );
      await flush();
      expect(notifyComposerReadiness.mock.calls).toEqual([
        ['visible-editable'],
      ]);
      const input = screen.getByRole('textbox', {
        name: /chat message input/i,
      });
      expect(document.activeElement).not.toBe(input);
      // Direct entity entry changes the composer layout and replaces its input.
      fireEvent.change(input, {
        target: { value: '/release ', selectionStart: 9 },
      });
      const replacement = screen.getByRole('combobox', {
        name: /chat message input/i,
      });
      expect(replacement).not.toBe(input);
      expect(input.isConnected).toBe(false);
      act(() => replacement.focus());
      await flush();
      expect(notifyComposerReadiness.mock.calls).toEqual([
        ['visible-editable'],
        ['visible-editable'],
        ['focused'],
      ]);
    } finally {
      view.unmount();
      raf.mockRestore();
      cancel.mockRestore();
      rect.mockRestore();
      visible.mockRestore();
      focus.mockRestore();
    }
  });

  it('emits exactly one onChange per keystroke (JOV-5325)', async () => {
    const user = userEvent.setup();
    const calls: string[] = [];

    function Harness() {
      const [value, setValue] = useState('');
      return (
        <ChatInput
          value={value}
          onChange={next => {
            calls.push(next);
            setValue(next);
          }}
          onSubmit={vi.fn()}
          isLoading={false}
          isSubmitting={false}
        />
      );
    }

    fastRender(withProviders(<Harness />));
    const textarea = screen.getByRole('textbox', {
      name: /chat message input/i,
    });

    await user.type(textarea, 'Hey');

    expect(calls).toEqual(['H', 'He', 'Hey']);
  });

  it('sets the textarea height inline so line growth snaps with the keystroke (JOV-5325)', () => {
    fastRender(withProviders(<ChatInput {...baseProps} />));

    const textarea = screen.getByRole('textbox', {
      name: /chat message input/i,
    }) as HTMLTextAreaElement;

    expect(textarea.style.height).toBe('24px');
  });

  it('preserves draft and focus when sending after multiline input', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    const { getByRole } = fastRender(
      withProviders(<ControlledChatInputHarness onSubmit={onSubmit} />)
    );

    const textarea = getByRole('textbox', { name: /chat message input/i });
    const sendButton = getByRole('button', { name: /send message/i });
    expect(sendButton).toBeDisabled();
    textarea.focus();
    await user.type(textarea, 'First line{Shift>}{Enter}{/Shift}Second line');
    expect(getByRole('textbox', { name: /chat message input/i })).toBe(
      textarea
    );
    expect(textarea).toHaveValue('First line\nSecond line');
    expect(sendButton).toBeEnabled();
    expect(onSubmit).not.toHaveBeenCalled();

    await user.click(sendButton);

    expect(onSubmit).toHaveBeenCalledTimes(1);
    expect(textarea).toHaveValue('First line\nSecond line');
    expect(textarea).toHaveFocus();
  });

  it('interrupts an active response before submitting the typed follow-up', async () => {
    const user = userEvent.setup();
    const onInterruptAndSend = vi.fn();
    const { getByRole } = fastRender(
      withProviders(
        <ChatInput
          {...baseProps}
          value='like a hoodie'
          isLoading
          onInterruptAndSend={onInterruptAndSend}
        />
      )
    );

    await user.click(getByRole('button', { name: /interrupt and send/i }));

    expect(onInterruptAndSend).toHaveBeenCalledTimes(1);
  });

  it('keeps attach enabled while the assistant is generating', () => {
    const { getByRole } = fastRender(
      withProviders(
        <ChatInput {...baseProps} isLoading onFileAttach={vi.fn()} />
      )
    );
    expect(getByRole('button', { name: /Attachment options/i })).toBeEnabled();
    expect(document.querySelector('[data-o-anchor]')).toBeNull();
  });

  it('does not lock the send control behind a spinner while generating', () => {
    const { getByRole } = fastRender(
      withProviders(<ChatInput {...baseProps} value='' isLoading />)
    );

    const sendButton = getByRole('button', { name: /send message/i });
    expect(sendButton).toBeDisabled();
    expect(sendButton.querySelector('.animate-spin')).toBeNull();
  });

  it('opens the file attach menu when clicking the plus button', async () => {
    const user = userEvent.setup();
    const onFileAttach = vi.fn();
    const { getByRole } = fastRender(
      withProviders(<ChatInput {...baseProps} onFileAttach={onFileAttach} />)
    );

    const textarea = getByRole('textbox', { name: /chat message input/i });
    textarea.focus();
    expect(textarea).toHaveFocus();

    // Click the plus button to open the attachment dropdown
    await user.click(getByRole('button', { name: /Attachment options/i }));

    // Dropdown menu receives focus when opened (standard Radix behavior)
    expect(getByRole('listbox')).toBeInTheDocument();
    expect(getByRole('option', { name: /Attach Files/i })).toBeInTheDocument();
    expect(screen.getByText('Attachments')).toBeInTheDocument();
    expect(
      screen.queryByText('Drop images anywhere in chat.')
    ).not.toBeInTheDocument();
    expect(screen.queryByRole('separator')).not.toBeInTheDocument();
  });

  it('keeps composer controls at stable dimensions while using heavier icons', () => {
    const { getByRole } = fastRender(
      withProviders(<ChatInput {...baseProps} onFileAttach={vi.fn()} />)
    );

    const attachButton = getByRole('button', { name: /Attachment options/i });
    const sendButton = getByRole('button', { name: /send message/i });

    expect(attachButton.className).toContain('h-9');
    expect(attachButton.className).toContain('w-9');
    expect(sendButton.className).toContain('h-9');
    expect(sendButton.className).toContain('w-9');
    expect(attachButton.querySelector('svg')?.getAttribute('class')).toContain(
      'h-4'
    );
    expect(sendButton.querySelector('svg')?.getAttribute('class')).toContain(
      'h-4'
    );
  });

  it('renders quick actions inside the slash menu instead of below the composer', () => {
    const onQuickActionSelect = vi.fn();
    fastRender(
      withProviders(
        <ChatInput
          {...baseProps}
          quickActions={[
            {
              label: 'Summarize this thread',
              prompt: 'Summarize this thread in three concise bullets.',
            },
          ]}
          onQuickActionSelect={onQuickActionSelect}
          variant='compact'
        />
      )
    );

    fireEvent.focus(
      screen.getByRole('textbox', { name: /chat message input/i })
    );
    fireEvent.change(
      screen.getByRole('textbox', { name: /chat message input/i }),
      {
        target: { value: '/' },
      }
    );

    expect(screen.queryByTestId('chat-input-quick-actions')).toBeNull();
    expect(screen.getByTestId('slash-command-menu')).toBeInTheDocument();
    expect(screen.getByText('Suggestions')).toBeInTheDocument();

    const action = screen.getByText('Summarize this thread').closest('button');
    expect(action).toBeTruthy();
    fireEvent.mouseDown(action!);
    expect(onQuickActionSelect).toHaveBeenCalledWith(
      'Summarize this thread in three concise bullets.'
    );
  });

  it('keeps the slash menu in flow when a recovery alert must stay visible', () => {
    fastRender(
      withProviders(
        <ChatInput
          {...baseProps}
          onPickerOpenChange={vi.fn()}
          pickerPlacement='flow'
        />
      )
    );

    fireEvent.change(
      screen.getByRole('textbox', { name: /chat message input/i }),
      { target: { value: '/' } }
    );

    const menu = screen.getByTestId('slash-command-menu');
    const placement = menu.parentElement?.parentElement;
    expect(placement?.className).toContain('relative');
    expect(placement?.className).not.toContain('absolute');
  });

  it('inserts selected slash skills at the typed slash location', () => {
    fastRender(withProviders(<ControlledChatInputHarness />));

    const textarea = screen.getByRole('textbox', {
      name: /chat message input/i,
    }) as HTMLTextAreaElement;
    fireEvent.focus(textarea);
    fireEvent.change(textarea, {
      target: {
        value: 'Please /feed',
        selectionStart: 12,
        selectionEnd: 12,
      },
    });

    const option = screen.getByRole('option', { name: /Send feedback/u });
    fireEvent.mouseDown(option);

    expect(textarea.value).toBe('Please /skill:submitFeedback');
  });

  it('renders the tokenized composer geometry', () => {
    fastRender(
      withProviders(
        <ChatInput {...baseProps} value='' onFileAttach={vi.fn()} />
      )
    );

    const surface = screen.getByTestId('chat-composer-surface');
    expect(surface).toHaveAttribute('data-interactive-ready', 'true');
    expect(surface).toHaveClass('system-b-chat-composer-surface');
    expect(surface).not.toHaveAttribute('data-hero');
    expect(surface).not.toHaveAttribute('data-expanded');
    expect(surface).not.toHaveAttribute('data-over-limit');
    expect(surface.className).not.toMatch(/--linear-|color-mix\(|shadow-\[/);

    const textarea = screen.getByRole('textbox', {
      name: /chat message input/i,
    });
    // The bare control paints nothing; the field host carries type and colour.
    const field = screen.getByTestId('chat-input-inline-field');
    expect(field.className).toContain('text-primary-token');
    expect(field.className).toContain('leading-6');
    expect(textarea).toHaveStyle({
      boxShadow: 'none',
      outline: 'none',
    });

    for (const buttonName of [/Attachment options/i, /send message/i]) {
      expect(
        screen.getByRole('button', { name: buttonName }).className
      ).toMatch(/h-9 w-9/);
    }
  });

  it('keeps the hero attach button ahead of the input field', () => {
    fastRender(
      withProviders(
        <ChatInput
          {...baseProps}
          value=''
          variant='hero'
          onFileAttach={vi.fn()}
        />
      )
    );

    const attachButton = screen.getByRole('button', {
      name: /Attachment options/i,
    });
    const inlineField = screen.getByTestId('chat-input-inline-field');

    expect(attachButton.compareDocumentPosition(inlineField)).toBe(
      Node.DOCUMENT_POSITION_FOLLOWING
    );
  });

  it('renders the hero pill for the empty state (narrow widths: narrow-pill test)', () => {
    fastRender(
      withProviders(
        <ChatInput
          {...baseProps}
          value=''
          onFileAttach={vi.fn()}
          variant='hero'
        />
      )
    );

    const surface = screen.getByTestId('chat-composer-surface');
    expect(surface.getAttribute('data-variant')).toBe('hero');
    expect(surface.style.maxWidth).toBe(
      serializedDeclaration('max-width', 'min(calc(100vw - 32px), 45rem)')
    );
    expect(surface.style.borderRadius).toBe('9999px');

    expect(screen.getByTestId('chat-composer-input-row').className).toContain(
      'min-h-13'
    );

    const inlineField = screen.getByTestId('chat-input-inline-field');
    expect(inlineField.className).toContain('min-h-8');

    const textarea = screen.getByRole('textbox', {
      name: /chat message input/i,
    });
    expect(textarea.className).toContain('system-b-chat-composer-input');
    expect(inlineField.className).toContain('text-primary-token');
    expect(inlineField.className).toContain('leading-6');
  });

  it('expands hero geometry while typing the first message in an empty chat', () => {
    fastRender(
      withProviders(
        <ChatInput
          {...baseProps}
          value='draft message'
          onFileAttach={vi.fn()}
          variant='hero'
        />
      )
    );

    const surface = screen.getByTestId('chat-composer-surface');
    expect(surface.style.borderRadius).toBe('24px');

    const inputRow = screen.getByTestId('chat-composer-input-row');
    expect(inputRow.className).toContain('grid');
    expect(inputRow.className).toContain('content-start');
    expect(inputRow.className).not.toContain('min-h-22');
  });

  it('keeps hero pill geometry when only external attachments are present', () => {
    const pendingFiles = [
      {
        id: 'p1',
        name: 'track.wav',
        size: 1024,
        mediaType: 'audio/wav',
        kind: 'audio',
        progress: 100,
        speed: 0,
        status: 'ready',
        kindLabel: 'WAV · audio',
      } as const,
    ];
    fastRender(
      withProviders(
        <ChatInput
          {...baseProps}
          value=''
          onFileAttach={vi.fn()}
          pendingFiles={pendingFiles}
          onRemoveFile={vi.fn()}
          variant='hero'
        />
      )
    );

    const surface = screen.getByTestId('chat-composer-surface');
    expect(surface.style.borderRadius).toBe('9999px');
    expect(surface).not.toHaveAttribute('data-expanded');

    const inputRow = screen.getByTestId('chat-composer-input-row');
    expect(inputRow.className).toContain('min-h-13');
    expect(inputRow.className).not.toContain('grid');
  });

  it('does not inflate the textarea row when typing with a ready audio attachment', () => {
    const pendingFiles = [
      {
        id: 'a1',
        name: 'demo.wav',
        size: 2048,
        mediaType: 'audio/wav',
        kind: 'audio',
        progress: 100,
        speed: 0,
        status: 'ready',
        kindLabel: 'WAV · audio',
      } as const,
    ];
    fastRender(
      withProviders(
        <ChatInput
          {...baseProps}
          value='transcribe this clip'
          onFileAttach={vi.fn()}
          pendingFiles={pendingFiles}
          onRemoveFile={vi.fn()}
          variant='hero'
        />
      )
    );

    const inlineField = screen.getByTestId('chat-input-inline-field');
    const inputRow = inlineField.parentElement;
    expect(inputRow?.className).toContain('content-start');
    expect(inputRow?.className).not.toContain('min-h-22');
    // Host holds the constant floor; a ready chip must not inflate the row.
    expect(inlineField.className).toContain('min-h-7');
    expect(inlineField.className).not.toContain('min-h-22');
  });

  it('hides the dictation control when speech input has no working path (JOV-INV-046)', () => {
    fastRender(withProviders(<ChatInput {...baseProps} />));

    expect(screen.queryByTestId('dictation-toggle')).not.toBeInTheDocument();
    expect(document.body.textContent ?? '').not.toMatch(/unavailable/i);
    expect(screen.getByRole('button', { name: /send message/i })).toBeEnabled();
  });

  it('removes dictation chrome when the surrounding flow disables it', () => {
    installMockSpeechRecognition();

    fastRender(
      withProviders(<ChatInput {...baseProps} dictationEnabled={false} />)
    );

    expect(screen.queryByTestId('dictation-toggle')).not.toBeInTheDocument();
    expect(
      screen.queryByRole('button', { name: /dictation|microphone/i })
    ).not.toBeInTheDocument();
  });

  it('starts push-to-talk dictation on pointer down and stops on release', async () => {
    installMockSpeechRecognition();

    fastRender(withProviders(<ChatInput {...baseProps} />));

    const dictationButton = await screen.findByTestId('dictation-toggle');
    await waitFor(() => expect(dictationButton).toBeEnabled());

    fireEvent.pointerDown(dictationButton);
    expect(MockSpeechRecognition.instances).toHaveLength(1);
    expect(MockSpeechRecognition.instances[0]?.start).toHaveBeenCalledTimes(1);
    expect(dictationButton).toHaveAttribute('aria-pressed', 'true');
    expect(screen.getByRole('status')).toHaveTextContent(/listening/i);

    fireEvent.pointerUp(dictationButton);
    expect(MockSpeechRecognition.instances[0]?.stop).toHaveBeenCalledTimes(1);
    expect(dictationButton).toHaveAttribute('aria-pressed', 'false');
  });

  it('toggles dictation from the keyboard when speech input is supported', async () => {
    const user = userEvent.setup();
    installMockSpeechRecognition();

    fastRender(withProviders(<ChatInput {...baseProps} />));

    const dictationButton = await screen.findByRole('button', {
      name: /hold to dictate/i,
    });
    await waitFor(() => expect(dictationButton).toBeEnabled());

    dictationButton.focus();
    await user.keyboard('{Enter}');

    expect(MockSpeechRecognition.instances).toHaveLength(1);
    expect(MockSpeechRecognition.instances[0]?.start).toHaveBeenCalledTimes(1);
    expect(dictationButton).toHaveAttribute('aria-pressed', 'true');

    await user.keyboard('{Enter}');
    expect(MockSpeechRecognition.instances[0]?.stop).toHaveBeenCalledTimes(1);
    expect(dictationButton).toHaveAttribute('aria-pressed', 'false');
  });

  it('streams partial transcripts into the composer while listening', async () => {
    installMockSpeechRecognition();

    function DraftHarness() {
      // No trailing space: the joiner must add exactly one at the seam.
      const [value, setValue] = useState('Draft');
      return (
        <ChatInput
          value={value}
          onChange={setValue}
          onSubmit={vi.fn()}
          isLoading={false}
          isSubmitting={false}
        />
      );
    }

    fastRender(withProviders(<DraftHarness />));

    const dictationButton = await screen.findByTestId('dictation-toggle');
    await waitFor(() => expect(dictationButton).toBeEnabled());

    fireEvent.pointerDown(dictationButton);
    const recognition = MockSpeechRecognition.instances[0];
    recognition?.onresult?.({
      results: [
        {
          0: { transcript: 'next tour dates', confidence: 1 },
          length: 1,
          item: (index: number) =>
            ({
              0: { transcript: 'next tour dates', confidence: 1 },
              length: 1,
              item: () => ({ transcript: 'next tour dates', confidence: 1 }),
            })[index],
        },
      ],
    } as Event);

    await waitFor(() => {
      expect(
        screen.getByRole('textbox', { name: /chat message input/i })
      ).toHaveValue('Draft next tour dates');
    });
  });

  it('surfaces microphone permission errors without blocking send', async () => {
    const user = userEvent.setup();
    installMockSpeechRecognition();

    fastRender(withProviders(<ChatInput {...baseProps} />));

    const dictationButton = await screen.findByTestId('dictation-toggle');
    await waitFor(() => expect(dictationButton).toBeEnabled());

    fireEvent.pointerDown(dictationButton);
    MockSpeechRecognition.instances[0]?.onerror?.({
      error: 'not-allowed',
    } as Event);

    await waitFor(() => {
      expect(screen.getByRole('alert')).toHaveTextContent(
        /microphone access was denied/i
      );
    });
    expect(screen.getByRole('button', { name: /send message/i })).toBeEnabled();
    expect(screen.getByTestId('chat-composer-surface')).not.toContainElement(
      screen.getByRole('alert')
    );
    screen.getByRole('button', { name: 'Dismiss' }).focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('alert')).toBeNull();
    expect(dictationButton).toHaveFocus();
  });

  it('never starts Web Speech in stale Electron and points at system dictation instead', async () => {
    installMockSpeechRecognition();
    setElectronAPI({ versions: { app: '0.1.0' } });

    fastRender(withProviders(<ChatInput {...baseProps} />));

    // Stale binaries cannot dictate through Web Speech either, so the mic
    // stays pressable only to explain how to dictate with the OS.
    const dictationButton = await screen.findByRole('button', {
      name: /show how to dictate/i,
    });
    expect(dictationButton).toBeEnabled();

    fireEvent.pointerDown(dictationButton);
    fireEvent.click(dictationButton);
    expect(MockSpeechRecognition.instances).toHaveLength(0);
    expect(screen.getByRole('status')).toHaveTextContent(/macOS dictation/i);
  });

  it('shows the system-dictation hint when the desktop bridge reports dictation unavailable', async () => {
    const user = userEvent.setup();
    installMockSpeechRecognition();
    setElectronAPI({
      platform: 'darwin',
      getDictationStatus: vi.fn().mockResolvedValue({
        ok: true,
        nativeAvailable: false,
        webSpeechFallbackAllowed: false,
        mode: 'unavailable',
        reason: 'web-speech-unsupported-in-electron-use-macos-system-dictation',
      }),
    });

    fastRender(withProviders(<ChatInput {...baseProps} />));

    const dictationButton = await screen.findByRole('button', {
      name: /show how to dictate/i,
    });
    fireEvent.click(dictationButton);

    expect(MockSpeechRecognition.instances).toHaveLength(0);
    const hint = screen.getByRole('status');
    expect(hint).toHaveTextContent(/press the 🎤 key/i);

    expect(hint.closest('[data-chat-composer-overlay="true"]')).toBeNull();
    within(hint)
      .getByRole('button', { name: /dismiss/i })
      .focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(dictationButton).toHaveFocus();
  });

  it('keeps dictation guidance reachable when the attachment picker opens', async () => {
    const user = userEvent.setup();
    setElectronAPI({ platform: 'darwin', versions: { app: '0.1.0' } });
    fastRender(
      withProviders(<ChatInput {...baseProps} onFileAttach={vi.fn()} />)
    );
    const dictationButton = await screen.findByRole('button', {
      name: /show how to dictate/i,
    });
    await user.click(dictationButton);
    await user.click(
      screen.getByRole('button', { name: /attachment options/i })
    );

    expect(screen.getByRole('listbox')).toBeInTheDocument();
    const hint = screen.getByRole('status');
    expect(
      within(hint).getByRole('button', { name: /dismiss/i })
    ).toBeVisible();
    await user.keyboard('{Escape}');
    expect(screen.queryByRole('listbox')).not.toBeInTheDocument();
    expect(hint).toBeInTheDocument();
    within(hint)
      .getByRole('button', { name: /dismiss/i })
      .focus();
    await user.keyboard('{Enter}');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(dictationButton).toHaveFocus();
  });

  it('preserves composer focus and draft when guidance is dismissed without owning focus', async () => {
    setElectronAPI({ platform: 'darwin', versions: { app: '0.1.0' } });
    fastRender(
      withProviders(<ChatInput {...baseProps} value='Keep this draft' />)
    );
    fireEvent.click(
      await screen.findByRole('button', { name: /show how to dictate/i })
    );
    const hint = screen.getByRole('status');
    const input = screen.getByRole('textbox');
    input.focus();
    fireEvent.click(within(hint).getByRole('button', { name: /dismiss/i }));
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
    expect(input).toHaveFocus();
    expect(input).toHaveValue('Keep this draft');
  });

  it('degrades to the system-dictation hint when Electron Web Speech fails with a network error', async () => {
    installMockSpeechRecognition();
    // Older desktop binaries still advertise the Web Speech fallback.
    setElectronAPI({
      platform: 'darwin',
      getDictationStatus: vi.fn().mockResolvedValue({
        ok: true,
        nativeAvailable: false,
        webSpeechFallbackAllowed: true,
        mode: 'web-speech',
        reason: 'native-unavailable',
      }),
    });

    fastRender(withProviders(<ChatInput {...baseProps} />));

    // In Electron the hint state enables the mic before the bridge promise
    // resolves, so wait for the live-dictation label, not just "enabled".
    const dictationButton = await screen.findByTestId('dictation-toggle');
    await waitFor(() =>
      expect(dictationButton).toHaveAccessibleName(/hold to dictate/i)
    );
    fireEvent.pointerDown(dictationButton);
    expect(MockSpeechRecognition.instances).toHaveLength(1);

    MockSpeechRecognition.instances[0]?.onerror?.({
      error: 'network',
    } as unknown as Event);

    // No misleading "needs a network connection" alert — the runtime simply
    // cannot dictate, so the affordance flips to the OS-dictation hint.
    await waitFor(() =>
      expect(dictationButton).toHaveAccessibleName(/show how to dictate/i)
    );
    expect(screen.queryByRole('alert')).not.toBeInTheDocument();
    expect(dictationButton).toHaveAttribute('aria-pressed', 'false');
  });

  it('seals dictation before send so late results cannot re-populate the composer', async () => {
    installMockSpeechRecognition();

    function SendHarness() {
      const [value, setValue] = useState('');
      return (
        <ChatInput
          value={value}
          onChange={setValue}
          onSubmit={() => setValue('')}
          isLoading={false}
          isSubmitting={false}
        />
      );
    }

    fastRender(withProviders(<SendHarness />));
    const textarea = screen.getByRole('textbox', {
      name: /chat message input/i,
    });
    const dictationButton = await screen.findByTestId('dictation-toggle');
    await waitFor(() => expect(dictationButton).toBeEnabled());

    fireEvent.pointerDown(dictationButton);
    const recognition = MockSpeechRecognition.instances[0];
    recognition?.onresult?.(speechResultEvent('ship the single'));
    await waitFor(() => expect(textarea).toHaveValue('ship the single'));

    fireEvent.pointerUp(dictationButton);
    fireEvent.keyDown(textarea, { key: 'Enter' });
    await waitFor(() => expect(textarea).toHaveValue(''));
    // Release already stopped the engine; send seals the session so the
    // stopped instance's generation is invalidated (no abort needed).
    expect(recognition?.stop).toHaveBeenCalledTimes(1);

    // The engine's trailing final result arrives after the draft was sent.
    recognition?.onresult?.(speechResultEvent('ship the single'));
    recognition?.onend?.();
    expect(textarea).toHaveValue('');
  });

  it('Escape while listening cancels dictation and restores the prior draft', async () => {
    installMockSpeechRecognition();

    function DraftHarness() {
      const [value, setValue] = useState('Keep this');
      return (
        <ChatInput
          value={value}
          onChange={setValue}
          onSubmit={vi.fn()}
          isLoading={false}
          isSubmitting={false}
        />
      );
    }

    fastRender(withProviders(<DraftHarness />));
    const textarea = screen.getByRole('textbox', {
      name: /chat message input/i,
    });
    const dictationButton = await screen.findByTestId('dictation-toggle');
    await waitFor(() => expect(dictationButton).toBeEnabled());

    fireEvent.click(dictationButton);
    const recognition = MockSpeechRecognition.instances[0];
    recognition?.onresult?.(speechResultEvent('wrong words'));
    await waitFor(() => expect(textarea).toHaveValue('Keep this wrong words'));

    fireEvent.keyDown(textarea, { key: 'Escape' });

    await waitFor(() => expect(textarea).toHaveValue('Keep this'));
    expect(recognition?.abort).toHaveBeenCalledTimes(1);
    expect(dictationButton).toHaveAttribute('aria-pressed', 'false');
    expect(screen.queryByRole('status')).not.toBeInTheDocument();
  });

  it('offers a Cancel action in the listening banner that restores the draft', async () => {
    installMockSpeechRecognition();

    function DraftHarness() {
      const [value, setValue] = useState('Keep this');
      return (
        <ChatInput
          value={value}
          onChange={setValue}
          onSubmit={vi.fn()}
          isLoading={false}
          isSubmitting={false}
        />
      );
    }

    fastRender(withProviders(<DraftHarness />));
    const textarea = screen.getByRole('textbox', {
      name: /chat message input/i,
    });
    const dictationButton = await screen.findByTestId('dictation-toggle');
    await waitFor(() => expect(dictationButton).toBeEnabled());

    fireEvent.click(dictationButton);
    MockSpeechRecognition.instances[0]?.onresult?.(
      speechResultEvent('scratch that')
    );
    await waitFor(() => expect(textarea).toHaveValue('Keep this scratch that'));

    fireEvent.click(screen.getByRole('button', { name: /cancel dictation/i }));

    await waitFor(() => expect(textarea).toHaveValue('Keep this'));
    expect(dictationButton).toHaveAttribute('aria-pressed', 'false');
  });

  it('restarts recognition when the engine ends mid-hold and keeps the banked text', async () => {
    installMockSpeechRecognition();

    function DraftHarness() {
      const [value, setValue] = useState('');
      return (
        <ChatInput
          value={value}
          onChange={setValue}
          onSubmit={vi.fn()}
          isLoading={false}
          isSubmitting={false}
        />
      );
    }

    fastRender(withProviders(<DraftHarness />));
    const textarea = screen.getByRole('textbox', {
      name: /chat message input/i,
    });
    const dictationButton = await screen.findByTestId('dictation-toggle');
    await waitFor(() => expect(dictationButton).toBeEnabled());

    fireEvent.pointerDown(dictationButton);
    const first = MockSpeechRecognition.instances[0];
    first?.onresult?.(speechResultEvent('first half'));
    await waitFor(() => expect(textarea).toHaveValue('first half'));

    // Chrome ends continuous sessions on its own (silence / ~60s cap).
    first?.onend?.();
    expect(MockSpeechRecognition.instances).toHaveLength(2);
    const second = MockSpeechRecognition.instances[1];
    expect(second?.start).toHaveBeenCalledTimes(1);
    expect(dictationButton).toHaveAttribute('aria-pressed', 'true');

    second?.onresult?.(speechResultEvent('second half'));
    await waitFor(() => expect(textarea).toHaveValue('first half second half'));

    fireEvent.pointerUp(dictationButton);
    expect(second?.stop).toHaveBeenCalledTimes(1);
    second?.onend?.();
    expect(MockSpeechRecognition.instances).toHaveLength(2);
    expect(dictationButton).toHaveAttribute('aria-pressed', 'false');
  });

  it('uses Web Speech fallback when the Electron bridge allows trusted dictation', async () => {
    const user = userEvent.setup();
    installMockSpeechRecognition();
    setElectronAPI({
      getDictationStatus: vi.fn().mockResolvedValue({
        ok: true,
        nativeAvailable: false,
        webSpeechFallbackAllowed: true,
        mode: 'web-speech',
        reason: 'native-unavailable',
      }),
    });

    fastRender(withProviders(<ChatInput {...baseProps} />));

    const dictationButton = await screen.findByTestId('dictation-toggle');
    await waitFor(() =>
      expect(dictationButton).toHaveAccessibleName(/hold to dictate/i)
    );

    dictationButton.focus();
    await user.keyboard('{Enter}');

    expect(MockSpeechRecognition.instances).toHaveLength(1);
    expect(MockSpeechRecognition.instances[0]?.start).toHaveBeenCalledTimes(1);
  });

  it('keeps structured chips inline with the editable text field', () => {
    fastRender(
      withProviders(
        <ChatInput
          {...baseProps}
          value=''
          chips={[
            {
              type: 'entity',
              kind: 'release',
              id: 'rel_1',
              label: 'Performance Budget',
              uid: 'chip-release-1',
            },
          ]}
          onRemoveChipAt={vi.fn()}
        />
      )
    );

    const inlineField = screen.getByTestId('chat-input-inline-field');
    expect(
      within(inlineField).getByText('Performance Budget')
    ).toBeInTheDocument();
    expect(screen.getByTitle('Release: Performance Budget')).toHaveStyle({
      '--jovie-entity-accent': 'var(--system-b-entity-chip-release-accent)',
    });
    expect(inlineField).toContainElement(
      screen.getByRole('textbox', { name: /chat message input/i })
    );
    expect(screen.getByTestId('chat-input-chip-tray')).toHaveClass('contents');
  });

  it('keeps mixed skill and entity chips inline and individually removable', async () => {
    const user = userEvent.setup();
    const onRemoveChipAt = vi.fn();

    fastRender(
      withProviders(
        <ChatInput
          {...baseProps}
          value=''
          chips={[
            {
              type: 'skill',
              id: 'generateAlbumArt',
              uid: 'chip-skill-1',
            },
            {
              type: 'entity',
              kind: 'release',
              id: 'rel_1',
              label: 'Take Me Over',
              uid: 'chip-release-1',
            },
          ]}
          onRemoveChipAt={onRemoveChipAt}
        />
      )
    );

    const inlineField = screen.getByTestId('chat-input-inline-field');
    expect(within(inlineField).getByTestId('skill-chip')).toHaveTextContent(
      'Generate album art'
    );
    expect(within(inlineField).getByTestId('entity-chip')).toHaveTextContent(
      'Take Me Over'
    );
    expect(inlineField).toContainElement(
      screen.getByRole('textbox', { name: /chat message input/i })
    );

    await user.click(
      screen.getByRole('button', { name: /remove take me over/i })
    );

    expect(onRemoveChipAt).toHaveBeenCalledWith(1);
  });

  it('lets keyboard users remove skill chips', async () => {
    const user = userEvent.setup();
    const onRemoveChipAt = vi.fn();

    fastRender(
      withProviders(
        <ChatInput
          {...baseProps}
          value=''
          chips={[
            {
              type: 'skill',
              id: 'generateAlbumArt',
              uid: 'chip-skill-1',
            },
          ]}
          onRemoveChipAt={onRemoveChipAt}
        />
      )
    );

    screen
      .getByRole('button', { name: /remove generate album art skill/i })
      .focus();
    await user.keyboard('{Enter}');

    expect(onRemoveChipAt).toHaveBeenCalledWith(0);
  });

  it('keeps empty submit disabled until content or attachments are present', async () => {
    const user = userEvent.setup();
    const onSubmit = vi.fn();
    fastRender(
      withProviders(<ChatInput {...baseProps} value='' onSubmit={onSubmit} />)
    );

    const sendButton = screen.getByRole('button', { name: /send message/i });
    expect(sendButton).toBeDisabled();
    await user.click(sendButton);
    expect(onSubmit).not.toHaveBeenCalled();

    // Form submit must also fail closed when the draft is empty.
    const form = screen.getByRole('form', { name: /compose a message/i });
    fireEvent.submit(form);
    expect(onSubmit).not.toHaveBeenCalled();

    expect(
      screen.getByRole('textbox', { name: /chat message input/i })
    ).not.toHaveAttribute('placeholder');
  });

  it('enables send when textarea DOM input is replayed into controlled state', async () => {
    fastRender(withProviders(<ControlledChatInputHarness />));

    const textarea = screen.getByRole('textbox', {
      name: /chat message input/i,
    });
    const sendButton = screen.getByRole('button', { name: /send message/i });
    expect(sendButton).toBeDisabled();

    fireEvent.input(textarea, {
      target: { value: 'typed while the page was still hydrating' },
    });

    await waitFor(() => expect(sendButton).toBeEnabled());
  });

  it('routes very large text pastes through the chunked insert helper', () => {
    const insertSpy = vi.spyOn(largeTextPaste, 'insertLargeTextAtCaret');
    const onChange = vi.fn();
    const largePaste = 'z'.repeat(5000);

    fastRender(
      withProviders(
        <ChatInput {...baseProps} value='hello' onChange={onChange} />
      )
    );

    const textarea = screen.getByRole('textbox', {
      name: /chat message input/i,
    }) as HTMLTextAreaElement;
    textarea.setSelectionRange(5, 5);

    fireEvent.paste(textarea, {
      clipboardData: {
        items: [],
        getData: (type: string) => (type === 'text/plain' ? largePaste : ''),
      },
    });

    expect(insertSpy).toHaveBeenCalledTimes(1);
    expect(insertSpy.mock.calls[0]?.[0]).toMatchObject({
      pastedText: largePaste,
      currentValue: 'hello',
    });
    insertSpy.mockRestore();
  });

  it('registers composer focus with the shell and exits on Escape', async () => {
    const user = userEvent.setup();

    function ShellFocusProbe() {
      const { isComposerFocused } = useComposerFocus();
      return (
        <div data-testid='shell-focus-state'>
          {isComposerFocused ? 'focused' : 'idle'}
        </div>
      );
    }

    fastRender(
      withProviders(
        <ComposerFocusProvider>
          <ShellFocusProbe />
          <ControlledChatInputHarness />
        </ComposerFocusProvider>
      )
    );

    const textarea = screen.getByRole('textbox', {
      name: /chat message input/i,
    });

    expect(screen.getByTestId('shell-focus-state')).toHaveTextContent('idle');
    await user.click(textarea);
    expect(screen.getByTestId('shell-focus-state')).toHaveTextContent(
      'focused'
    );
    await user.keyboard('{Escape}');
    expect(screen.getByTestId('shell-focus-state')).toHaveTextContent('idle');
    expect(textarea).not.toHaveFocus();
  });

  it('shows the stop action while streaming even when the draft is empty', async () => {
    const user = userEvent.setup();
    const onStop = vi.fn();
    fastRender(
      withProviders(
        <ChatInput {...baseProps} value='' isStreaming onStop={onStop} />
      )
    );

    const stopButton = screen.getByRole('button', {
      name: /stop generating/i,
    });
    expect(stopButton).toBeEnabled();
    await user.click(stopButton);
    expect(onStop).toHaveBeenCalledTimes(1);
  });

  // @coverage-via source receipt (JOV-4421): assert the exact component source
  // so the receipt resolves with executable evidence for this file.
  it('is the covered source for the @coverage-via receipt from ChatInput.tsx', () => {
    const source = readSource('components/jovie/components/ChatInput.tsx');
    expect(source).toContain('export const ChatInput');
    // Dictation sealing contract this PR introduces (JOV-5873).
    expect(source).toContain('sealDictationForSend');
  });
});
