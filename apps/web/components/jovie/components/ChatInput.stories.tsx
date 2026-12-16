import '../../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import {
  type ComponentProps,
  type FormEvent,
  type ReactNode,
  useEffect,
  useState,
} from 'react';
import { fn } from 'storybook/test';
import { OPresenceProvider } from '@/components/organisms/o-presence/OPresenceProvider';
import { PageComposerHost } from '@/components/organisms/o-presence/PageComposerHost';
import type { ElectronAPI } from '@/lib/desktop/electron-bridge';
import { queryKeys } from '@/lib/queries';
import { ChatEmptyStateComposerRegion } from './ChatEmptyStateComposerRegion';
import { ChatEmptyStateGreeting } from './ChatEmptyStateGreeting';
import { ChatEmptyStateOpportunityCards } from './ChatEmptyStateOpportunityCards';
import { ChatInput } from './ChatInput';
import { EntityResolutionProvider } from './EntityResolutionProvider';

type ChatInputStoryProps = ComponentProps<typeof ChatInput>;

function ControlledChatInput({
  clearOnSubmit = false,
  ...args
}: ChatInputStoryProps & {
  /** Send like the app: record the draft, then clear the composer. */
  readonly clearOnSubmit?: boolean;
}) {
  const [draft, setDraft] = useState(args.value);
  const [sent, setSent] = useState<readonly string[]>([]);

  useEffect(() => {
    setDraft(args.value);
  }, [args.value]);

  const handleChange = (nextValue: string) => {
    setDraft(nextValue);
    args.onChange(nextValue);
  };

  const handleSubmit = (event?: FormEvent) => {
    args.onSubmit(event);
    if (!clearOnSubmit) return;
    setSent(previous => [...previous, draft]);
    setDraft('');
  };

  return (
    <div className='w-[min(44rem,calc(100vw-2rem))]'>
      <ChatInput
        {...args}
        value={draft}
        onChange={handleChange}
        onSubmit={handleSubmit}
      />
      {clearOnSubmit ? (
        <output data-testid='chat-input-story-sent' className='sr-only'>
          {JSON.stringify(sent)}
        </output>
      ) : null}
    </div>
  );
}

const meta = {
  title: 'Jovie/Components/ChatInput',
  component: ChatInput,
  parameters: {
    layout: 'centered',
    backgrounds: { default: 'dark' },
    jovie: {
      uncoveredProps: [
        'mention',
        'containerRef',
        'hiddenDivRef',
        'internalTextareaRef',
        'micButtonRef',
        'handleKeyDown',
        'isAtMaxHeight',
        'measuredHeight',
        'reducedMotion',
        'isNearLimit',
        'hasAttachButton',
        'plusMenuOpen',
        'setPlusMenuOpen',
        'handlePreserveFocus',
        'event',
        'isDictationSupported',
        'isListening',
        'dictationUnavailableHint',
        'handleMicUnavailable',
        'handleMicPushStart',
        'handleMicPushEnd',
        'handleMicToggle',
        'canSend',
        'canInterruptAndSend',
        'onSend',
        'setIsFocused',
        'setComposerFocused',
        'isPickerOpen',
        'useHeroPill',
        'pickerListId',
        'pickerActiveRowId',
        'isHero',
      ],
    },
  },
  args: {
    value: '',
    onChange: fn(),
    onSubmit: fn(),
    onInterruptAndSend: fn(),
    isLoading: false,
    isSubmitting: false,
    placeholder: 'Ask Jovie anything...',
    variant: 'hero',
    onFileAttach: fn(),
    onAudioAttach: fn(),
    isFileProcessing: false,
    onPaste: fn(),
    onPickerOpenChange: fn(),
    dictationEnabled: false,
  },
  render: args => <ControlledChatInput {...args} />,
} satisfies Meta<typeof ChatInput>;

export default meta;
type Story = StoryObj<typeof meta>;

export const Empty: Story = {};

export const ReleaseChip: Story = {
  args: {
    variant: 'default',
    chips: [
      {
        type: 'entity',
        uid: 'release-1',
        kind: 'release',
        id: 'rel_1',
        label: 'Seaside Heights',
      },
    ],
    onRemoveChipAt: fn(),
  },
  render: args => {
    const client = new QueryClient();
    client.setQueryData(queryKeys.releases.matrix('demo'), [
      {
        id: 'rel_1',
        profileId: 'demo',
        title: 'Seaside Heights',
        artworkUrl: '/images/demo/artwork-1.png',
        releaseType: 'single',
        status: 'released',
      },
    ]);
    return (
      <QueryClientProvider client={client}>
        <EntityResolutionProvider profileId='demo'>
          <OPresenceProvider>
            <PageComposerHost>
              <ControlledChatInput {...args} />
            </PageComposerHost>
          </OPresenceProvider>
        </EntityResolutionProvider>
      </QueryClientProvider>
    );
  },
};

export const Drafting: Story = {
  args: {
    value: 'Draft a concise release announcement for Friday.',
    variant: 'default',
  },
};

export const HeroDrafting: Story = {
  args: { ...Drafting.args, variant: 'hero' },
};

export const ProcessingFile: Story = {
  args: {
    value: 'Use the attached cover art for the campaign.',
    isFileProcessing: true,
    variant: 'default',
  },
};

export const Streaming: Story = {
  args: {
    value: 'Tighten the opening paragraph.',
    isLoading: true,
    isStreaming: true,
    onStop: fn(),
    variant: 'compact',
  },
};

/** Docked fixture for palette and recoverable microphone-error geometry. */
const bottomDocked = (Story: () => ReactNode) => (
  <div className='flex h-screen items-end justify-center p-6'>
    <Story />
  </div>
);

export const Docked: Story = {
  parameters: { layout: 'fullscreen' },
  args: { dictationEnabled: true },
  decorators: [bottomDocked],
};

/**
 * The empty-chat composer docked at the bottom, as the app renders it, with a
 * send that clears the draft. tests/e2e/storybook-chat-composer-typing.spec.ts
 * drives the whole typing flow here.
 */
// Action spies serialize the whole synthetic event into the Actions panel
// (about 400ms per paste), a long frame the app itself never pays. The frame
// test times the composer, so its handlers are plain no-ops.
const noop = () => {};

export const TypingFlow: Story = {
  parameters: { layout: 'fullscreen' },
  decorators: [bottomDocked],
  render: args => (
    <ControlledChatInput
      {...args}
      onChange={noop}
      onSubmit={noop}
      onPaste={noop}
      onPickerOpenChange={noop}
      clearOnSubmit
    />
  ),
};

/** The thread composer (compact) through the same flow. */
export const TypingFlowCompact: Story = {
  ...TypingFlow,
  args: { variant: 'compact' },
};

function DesktopGuidanceFixture({
  args,
  centered = false,
}: {
  readonly args: ChatInputStoryProps;
  readonly centered?: boolean;
}) {
  const [ready, setReady] = useState(false);
  const [draft, setDraft] = useState(args.value);
  useEffect(() => {
    const previous = Object.getOwnPropertyDescriptor(window, 'electronAPI');
    const bridge = {
      platform: 'darwin',
      getDictationStatus: async () => ({
        ok: true,
        nativeAvailable: false,
        webSpeechFallbackAllowed: false,
        mode: 'unavailable',
        reason: 'storybook-system-dictation-guidance',
      }),
    } satisfies Partial<ElectronAPI>;
    Object.defineProperty(window, 'electronAPI', {
      configurable: true,
      value: bridge,
    });
    setReady(true);
    return () => {
      if (previous) Object.defineProperty(window, 'electronAPI', previous);
      else Reflect.deleteProperty(window, 'electronAPI');
    };
  }, []);
  if (!ready) return null;
  return (
    <div className='h-screen p-4'>
      <ChatEmptyStateComposerRegion
        stableDocked={!centered}
        onSelectSample={fn()}
        above={
          centered ? undefined : (
            <div className='space-y-4'>
              <ChatEmptyStateGreeting firstName='Tim' />
              <ChatEmptyStateOpportunityCards
                cards={[
                  {
                    id: 'release-checklist',
                    signalType: 'other',
                    typeLabel: 'Suggestion',
                    title: 'Review your release checklist',
                    why: 'Check artwork, credits and links before the release.',
                    createdAt: '2026-01-15T12:00:00.000Z',
                    primaryActionLabel: 'Review',
                    status: 'pending',
                    category: 'suggestion',
                  },
                ]}
                onSelect={card => setDraft(card.title)}
              />
            </div>
          )
        }
      >
        <ChatInput {...args} value={draft} onChange={setDraft} />
      </ChatEmptyStateComposerRegion>
    </div>
  );
}

export const DesktopGuidanceDocked: Story = {
  parameters: { layout: 'fullscreen' },
  args: { dictationEnabled: true },
  render: args => <DesktopGuidanceFixture args={args} />,
};

export const DesktopGuidanceCentered: Story = {
  parameters: { layout: 'fullscreen' },
  args: { dictationEnabled: true },
  render: args => <DesktopGuidanceFixture args={args} centered />,
};

export const DesktopGuidanceLight: Story = {
  ...DesktopGuidanceDocked,
  parameters: { layout: 'fullscreen', themes: { themeOverride: 'light' } },
};
