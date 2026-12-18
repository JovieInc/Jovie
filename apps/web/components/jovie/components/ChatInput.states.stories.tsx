import '../../../styles/system-b-app.css';
import type { Meta, StoryObj } from '@storybook/nextjs-vite';
import { type ComponentProps, useEffect, useState } from 'react';
import { fn } from 'storybook/test';
import { ChatInput } from './ChatInput';

/**
 * Rendered states of the Jovie chat composer. The default stories live in
 * ChatInput.stories.tsx. Chat is founder locked against a visual redesign:
 * every state is the shipped composer with different runtime props.
 */
type ChatInputStoryProps = ComponentProps<typeof ChatInput>;

function ControlledChatInput(args: ChatInputStoryProps) {
  const [draft, setDraft] = useState(args.value);

  useEffect(() => {
    setDraft(args.value);
  }, [args.value]);

  return (
    <div className='w-full max-w-2xl'>
      <ChatInput
        {...args}
        value={draft}
        onChange={nextValue => {
          setDraft(nextValue);
          args.onChange(nextValue);
        }}
      />
    </div>
  );
}

const meta = {
  title: 'Jovie/Components/ChatInput/States',
  component: ChatInput,
  parameters: { layout: 'centered', backgrounds: { default: 'dark' } },
  args: {
    value: '',
    onChange: fn(),
    onSubmit: fn(),
    onInterruptAndSend: fn(),
    isLoading: false,
    isSubmitting: false,
    placeholder: 'Ask Jovie anything...',
    variant: 'default',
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

/** The first message is sending: the composer holds its input disabled. */
export const LoadingSending: Story = {
  args: { value: 'Announce the release on Friday.', isSubmitting: true },
};

/** The send failed: the draft is kept and the composer stays available. */
export const ErrorSendFailed: Story = {
  args: {
    value: 'Announce the release on Friday.',
    variant: 'default',
  },
  render: args => (
    <div className='space-y-2'>
      <ControlledChatInput {...args} />
      <p className='text-xs text-secondary-token'>
        Message failed to send. Your draft is kept. Try again.
      </p>
    </div>
  ),
};

/** Only attachments are present: no text yet, the send stays disabled. */
export const PartialAttachmentOnly: Story = {
  args: {
    value: '',
    isFileProcessing: true,
    variant: 'default',
  },
};

/** A long multi-line draft at the composer's max height. */
export const LongContentDraft: Story = {
  args: {
    value: Array.from(
      { length: 8 },
      (_, index) =>
        `Line ${index + 1}: draft the release announcement, the fan alert and the tour tie-in for this Friday.`
    ).join('\n'),
    variant: 'default',
  },
};

/** Offline: the draft is kept and the composer reports it cannot send. */
export const OfflineDraftKept: Story = {
  args: { value: 'Draft the announcement.', variant: 'default' },
  render: args => (
    <div className='space-y-2'>
      <ControlledChatInput {...args} />
      <p className='text-xs text-secondary-token'>
        You are offline. Your draft is kept until you reconnect.
      </p>
    </div>
  ),
};

/** Permission: the composer is read-only while the account is locked. */
export const PermissionReadOnly: Story = {
  args: { value: 'Draft the announcement.', variant: 'default' },
  render: args => (
    <div className='space-y-2'>
      <ControlledChatInput {...args} />
      <p className='text-xs text-secondary-token'>
        Chat is read-only until this workspace is verified.
      </p>
    </div>
  ),
};

/** Right-to-left layout mirrors the composer chrome. */
export const RtlOverflow: Story = {
  args: { value: 'اكتب الإعلان', variant: 'default' },
  decorators: [
    Story => (
      <div dir='rtl' lang='ar'>
        <Story />
      </div>
    ),
  ],
};
