'use client';

// @coverage-via apps/web/components/jovie/components/SourceEvidence.test.tsx

import { Button, SimpleTooltip } from '@jovie/ui';
import { Check, Copy } from 'lucide-react';
import { motion, useReducedMotion } from 'motion/react';
import { memo, useEffect, useRef, useState } from 'react';
import { useClipboard } from '@/hooks/useClipboard';
import { copyMarkdownToClipboard } from '@/lib/chat/copy-markdown';
import { fileDisplayName } from '@/lib/chat/file-display-name';
import { stripMachineContext } from '@/lib/chat/machine-context';
import { parseTokens } from '@/lib/chat/tokens';
import type { EnrichedFact } from '@/lib/profile-facts/enrichment';
import { cn } from '@/lib/utils';
import { isFilm, readPreview } from '../chat-films';
import { SourceEvidenceProvider } from '../source-evidence-context';
import { getRenderableToolEvents, ToolPartsRenderer } from '../tool-ui';
import type { MessagePart } from '../types';
import { getMessageText } from '../utils';
import { AssistantMessageText } from './AssistantMessageText';
import { ChatFeedbackControl } from './ChatFeedbackControl';
import { ChatFilm } from './ChatFilm';
import { ChatStepLimitAffordance } from './ChatStepLimitAffordance';
import { FileAttachmentChip } from './FileAttachmentChip';
import { ImageAttachmentChip } from './ImageAttachmentChip';
import { TokenizedText } from './TokenizedText';

/** Length as read on screen: entity tokens count as their chip label. */
function visibleTokenLength(text: string): number {
  return parseTokens(text).reduce(
    (total, token) =>
      total +
      (token.type === 'text'
        ? token.value.length
        : token.type === 'entity'
          ? token.label.length + 2
          : token.id.length),
    0
  );
}

interface ChatMessageProps {
  readonly id: string;
  readonly role: 'user' | 'assistant' | 'system';
  readonly parts: readonly MessagePart[];
  readonly sourceFacts?: readonly EnrichedFact[];
  /** Whether this message is actively being streamed from the AI. */
  readonly isStreaming?: boolean;
  /** Whether this is a synthetic pending placeholder (compact live typing bubble). */
  readonly isThinking?: boolean;
  /** Avatar URL for user messages. */
  readonly avatarUrl?: string | null;
  /** Profile ID for interactive tool cards (avatar upload, link confirmation). */
  readonly profileId?: string;
  /** Skip entrance animation for messages loaded from persistence. */
  readonly skipEntrance?: boolean;
  /** Show the inline continue affordance after a tool-step cap stop. */
  readonly toolStepCapExhausted?: boolean;
  /** Persisted chat turn id — enables model attribution for feedback votes. */
  readonly turnId?: string;
  /** Conversation id for feedback rows. */
  readonly conversationId?: string;
  /**
   * Render 👍/👎 feedback controls on assistant messages and tool results.
   * Enabled on the authenticated app chat surface; off for onboarding and
   * other anonymous embeds where votes cannot be attributed to a user.
   */
  readonly enableFeedback?: boolean;
  /** Preserve canonical text bubbles while letting compact embeds keep inline tool geometry. */
  readonly toolVariant?: 'chat' | 'inline';
  /** Inline embeds can hide assistant actions without forking message bubbles. */
  readonly showAssistantActions?: boolean;
  /**
   * Render generic app tool cards/status rows. Callers with surface-specific
   * tool cards can opt out and render their own tool UI beside the message.
   */
  readonly renderTools?: boolean;
}

function areChatMessagePropsEqual(
  previous: ChatMessageProps,
  next: ChatMessageProps
): boolean {
  return (
    previous.id === next.id &&
    previous.role === next.role &&
    previous.parts === next.parts &&
    previous.sourceFacts === next.sourceFacts &&
    previous.isStreaming === next.isStreaming &&
    previous.isThinking === next.isThinking &&
    previous.avatarUrl === next.avatarUrl &&
    previous.profileId === next.profileId &&
    previous.skipEntrance === next.skipEntrance &&
    previous.renderTools === next.renderTools &&
    previous.toolStepCapExhausted === next.toolStepCapExhausted &&
    previous.turnId === next.turnId &&
    previous.conversationId === next.conversationId &&
    previous.enableFeedback === next.enableFeedback &&
    previous.toolVariant === next.toolVariant &&
    previous.showAssistantActions === next.showAssistantActions
  );
}

export const ChatMessage = memo(function ChatMessage({
  id,
  role,
  parts,
  sourceFacts = [],
  isStreaming,
  isThinking,
  profileId,
  skipEntrance,
  renderTools = true,
  toolStepCapExhausted = false,
  turnId,
  conversationId,
  enableFeedback = false,
  toolVariant = 'chat',
  showAssistantActions = true,
}: ChatMessageProps) {
  const isUser = role === 'user';
  const { copy, isSuccess: fallbackCopySuccess } = useClipboard();
  const [markdownCopied, setMarkdownCopied] = useState(false);
  const markdownCopyTimeoutRef = useRef<ReturnType<typeof setTimeout> | null>(
    null
  );
  const rawMessageText = getMessageText(parts);
  // User bubbles show only what the person wrote: never machine context.
  const messageText = isUser
    ? stripMachineContext(rawMessageText)
    : rawMessageText;
  const isCopySuccess = markdownCopied || fallbackCopySuccess;

  useEffect(() => {
    return () => {
      if (markdownCopyTimeoutRef.current) {
        clearTimeout(markdownCopyTimeoutRef.current);
      }
    };
  }, []);

  const handleCopyMessage = () => {
    void copyMarkdownToClipboard(messageText).then(success => {
      if (success) {
        setMarkdownCopied(true);
        if (markdownCopyTimeoutRef.current) {
          clearTimeout(markdownCopyTimeoutRef.current);
        }
        markdownCopyTimeoutRef.current = setTimeout(() => {
          setMarkdownCopied(false);
        }, 2000);
        return;
      }
      void copy(messageText);
    });
  };
  const shouldReduceMotion = useReducedMotion();
  const toolEvents = getRenderableToolEvents(parts);
  // Finished tool events already carry their own feedback control; a second
  // message-level row would stack two thumbs rows under one reply.
  const hasToolFeedback =
    renderTools &&
    toolEvents.some(
      event => event.state === 'succeeded' || event.state === 'failed'
    );
  const fileParts = parts.filter(
    (
      p
    ): p is MessagePart & {
      url: string;
      mediaType?: string;
      filename?: string;
      name?: string;
    } => p.type === 'file' && typeof p.url === 'string'
  );
  const attachments = (() => {
    const seenFileKeys = new Map<string, number>();
    return fileParts.map(file => {
      const seenCount = seenFileKeys.get(file.url) ?? 0;
      seenFileKeys.set(file.url, seenCount + 1);
      const dedupeKey =
        seenCount === 0 ? file.url : `${file.url}-${seenCount + 1}`;
      const mediaType =
        typeof file.mediaType === 'string' ? file.mediaType : '';
      return {
        dedupeKey,
        url: file.url,
        // AI SDK file parts carry `filename`; older parts used `name`.
        name: file.filename ?? file.name,
        mediaType,
        isImage: mediaType.startsWith('image/'),
      };
    });
  })();
  const films = isUser ? attachments.filter(isFilm) : [];
  const attachmentChips = attachments.filter(chip => !isFilm(chip));
  const hasAssistantContent =
    Boolean(messageText) || toolEvents.length > 0 || toolStepCapExhausted;
  // Keep a compact live bubble up while the stream is open but no renderable
  // content has arrived yet. Without this, the pending→streaming transition
  // collapses the reply row to blank until the first token lands (GH-11921).
  const showThinkingIndicator =
    Boolean(isThinking) ||
    (!isUser && Boolean(isStreaming) && !hasAssistantContent);
  const useUserPillBubble =
    isUser &&
    attachmentChips.length === 0 &&
    !messageText.includes('\n') &&
    visibleTokenLength(messageText) <= 44;
  const userAttachmentContent = attachmentChips.map(chip =>
    chip.isImage ? (
      <ImageAttachmentChip
        key={chip.dedupeKey}
        url={chip.url}
        name={chip.name}
        tone='onLight'
      />
    ) : (
      <FileAttachmentChip
        key={chip.dedupeKey}
        url={chip.url}
        name={chip.name}
        mediaType={chip.mediaType}
        tone='onLight'
      />
    )
  );

  return (
    <motion.div
      data-message-id={id}
      data-role={role}
      className={cn(
        'system-b-chat-message-row group/message',
        films.length
          ? 'flex-col items-end'
          : isUser
            ? 'justify-end'
            : 'justify-start'
      )}
      initial={skipEntrance || shouldReduceMotion ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      transition={{ duration: 0.2, ease: 'easeOut' }}
    >
      {films.map(chip => (
        <ChatFilm
          key={chip.dedupeKey}
          src={chip.url}
          title={fileDisplayName(chip.url, chip.name)}
          {...readPreview(chip.url)}
        />
      ))}
      {isUser ? (
        films.length &&
        !attachmentChips.length &&
        !messageText ? null : attachmentChips.length > 0 && !messageText ? (
          <div
            className='system-b-chat-user-attachments'
            data-testid='chat-user-attachment-frame'
            data-has-message='false'
          >
            {userAttachmentContent}
          </div>
        ) : (
          <div
            data-testid='chat-user-bubble'
            data-bubble-shape={useUserPillBubble ? 'pill' : 'rectangle'}
            className='system-b-chat-user-bubble'
          >
            {attachmentChips.length > 0 && (
              <div
                className='system-b-chat-user-attachments'
                data-has-message={messageText ? 'true' : 'false'}
              >
                {userAttachmentContent}
              </div>
            )}
            {messageText && (
              <div className='system-b-chat-user-text'>
                <TokenizedText content={messageText} tone='onLight' />
              </div>
            )}
          </div>
        )
      ) : (
        <div className='system-b-chat-assistant-frame'>
          {showThinkingIndicator ? (
            <div
              data-testid='chat-loading-indicator'
              className='system-b-chat-loading-indicator'
              role='status'
              aria-live='polite'
              aria-label='Jovie Is Responding'
            >
              <div
                className='system-b-chat-typing-bubble'
                data-testid='chat-typing-bubble'
                aria-hidden='true'
              >
                <span className='system-b-chat-typing-dot' />
                <span className='system-b-chat-typing-dot' />
                <span className='system-b-chat-typing-dot' />
              </div>
            </div>
          ) : null}

          {!showThinkingIndicator && hasAssistantContent ? (
            <div className='system-b-chat-assistant-stack'>
              {messageText ? (
                <div
                  data-testid='chat-message-reply'
                  className='system-b-chat-message-reply'
                >
                  <SourceEvidenceProvider facts={sourceFacts}>
                    <AssistantMessageText
                      content={messageText}
                      isStreaming={Boolean(isStreaming)}
                    />
                  </SourceEvidenceProvider>
                </div>
              ) : null}

              {renderTools ? (
                <ToolPartsRenderer
                  isStreaming={isStreaming}
                  parts={parts}
                  profileId={profileId}
                  variant={toolVariant}
                  hasMessageText={Boolean(messageText)}
                  feedback={
                    enableFeedback && !isStreaming
                      ? { messageId: id, turnId, conversationId }
                      : undefined
                  }
                />
              ) : null}

              {toolStepCapExhausted ? <ChatStepLimitAffordance /> : null}
            </div>
          ) : null}

          {/* Copy row is always rendered when there is content to reserve its
              height and prevent a layout shift when streaming ends (JOV-11948).
              The button is hidden via aria-hidden + pointer-events while
              streaming; CSS opacity:0 already hides it visually on non-hover. */}
          {showAssistantActions && !showThinkingIndicator && messageText ? (
            <div
              className='system-b-chat-copy-row'
              aria-hidden={isStreaming ? true : undefined}
              style={isStreaming ? { pointerEvents: 'none' } : undefined}
            >
              {!isStreaming ? (
                <>
                  <SimpleTooltip
                    content={isCopySuccess ? 'Copied!' : 'Copy response'}
                  >
                    <Button
                      type='button'
                      variant='ghost'
                      size='icon'
                      onClick={handleCopyMessage}
                      className='h-7 w-7 shadow-none'
                      aria-label={
                        isCopySuccess ? 'Copied to clipboard' : 'Copy message'
                      }
                    >
                      {isCopySuccess ? (
                        <Check className='system-b-chat-copy-icon' />
                      ) : (
                        <Copy className='system-b-chat-copy-icon' />
                      )}
                    </Button>
                  </SimpleTooltip>
                  {enableFeedback && !hasToolFeedback ? (
                    <ChatFeedbackControl
                      messageId={id}
                      turnId={turnId}
                      conversationId={conversationId}
                      excerpt={messageText}
                    />
                  ) : null}
                </>
              ) : null}
            </div>
          ) : null}
        </div>
      )}
    </motion.div>
  );
}, areChatMessagePropsEqual);
