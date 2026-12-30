'use client';

import {
  lazy,
  type ReactNode,
  Suspense,
  useEffect,
  useMemo,
  useRef,
} from 'react';
import {
  type ChatToken,
  type EntityKind,
  parseTokens,
  type TextToken,
} from '@/lib/chat/tokens';
import { skillById } from '@/lib/commands/registry';
import { EntityChipPopover } from './EntityChipPopover';
import { EntityMentionSpan } from './EntityMentionSpan';
import { useEntityResolution } from './EntityResolutionProvider';

/**
 * The markdown engine (streamdown + remark) is ~460 KB decoded and is not
 * needed to paint an empty chat, so it is a separate chunk. It is requested
 * once the main thread is idle after load, so the first assistant reply
 * normally finds it cached; until then the plain text shows in the same box.
 */
const loadChatMarkdown = () =>
  import('./ChatMarkdown').then(module => ({ default: module.ChatMarkdown }));
const LazyChatMarkdown = lazy(loadChatMarkdown);
const LazyAssistantMarkdoc = lazy(async () => {
  const { resolveChatMarkdoc } = await import('@/lib/chat/markdoc');

  function AssistantMarkdoc({
    content,
    isStreaming = false,
  }: AssistantMessageTextProps) {
    const { markdown, invalidTagCount } = useMemo(
      () => resolveChatMarkdoc(content, isStreaming),
      [content, isStreaming]
    );
    const warnedContent = useRef<string | undefined>(undefined);

    useEffect(() => {
      if (
        !isStreaming &&
        invalidTagCount > 0 &&
        warnedContent.current !== content
      ) {
        warnedContent.current = content;
        console.warn('chat.markdoc.invalid_tag', { invalidTagCount });
      }
    }, [content, invalidTagCount, isStreaming]);

    return (
      <PlainAssistantMessageText content={markdown} isStreaming={isStreaming} />
    );
  }

  return { default: AssistantMarkdoc };
});

if (typeof window !== 'undefined') {
  const idle = (
    window as Window & {
      requestIdleCallback?: (callback: () => void) => number;
    }
  ).requestIdleCallback;
  const warm = () => void loadChatMarkdown();
  if (idle) idle(warm);
  else window.setTimeout(warm, 2000);
}

function tokenKey(token: Exclude<ChatToken, TextToken>, index: number) {
  if (token.type === 'entity') {
    return `${token.kind}:${token.id}:${index}`;
  }
  return `skill:${token.id}:${index}`;
}

interface AssistantMessageTextProps {
  readonly content: string;
  readonly isStreaming?: boolean;
}

/**
 * Renders assistant reply text with progressive-disclosure entity spans.
 * Wire tokens become subdued accent underlines; hover opens the detail card.
 * Plain markdown segments still flow through `ChatMarkdown`.
 */
export function AssistantMessageText({
  content: rawContent,
  isStreaming = false,
}: AssistantMessageTextProps) {
  const content = rawContent.replace(/\s*\(source:\s*enrichment\)/gi, '');
  const tagStart = content.indexOf('{%');
  if (tagStart !== -1) {
    return (
      <Suspense
        fallback={
          <PlainAssistantMessageText
            content={content.slice(0, tagStart)}
            isStreaming={isStreaming}
          />
        }
      >
        <LazyAssistantMarkdoc content={content} isStreaming={isStreaming} />
      </Suspense>
    );
  }
  return (
    <PlainAssistantMessageText
      content={
        isStreaming && content.endsWith('{') ? content.slice(0, -1) : content
      }
      isStreaming={isStreaming}
    />
  );
}

function PlainAssistantMessageText({
  content,
  isStreaming,
}: AssistantMessageTextProps) {
  // The whole reply is one markdown text. Each mention holds its place as a
  // link that ChatMarkdown swaps for the chip, so a sentence, a list item or a
  // bold phrase that names a release stays in one piece.
  const { markdown, words, mentions } = useMemo(() => {
    const mentions: ReactNode[] = [];
    const words: ReactNode[] = [];
    let markdown = '';
    for (const [index, token] of parseTokens(content).entries()) {
      if (token.type === 'text') {
        markdown += token.value;
        words.push(token.value);
        continue;
      }
      const key = tokenKey(token, index);
      const mention =
        token.type === 'entity' ? (
          <AssistantEntityMention
            key={key}
            kind={token.kind}
            id={token.id}
            label={token.label}
          />
        ) : (
          <AssistantSkillMention key={key} id={token.id} />
        );
      // `![` would start an image.
      markdown = markdown.replace(/!$/, '\\!');
      markdown += `[mention](#mention-${mentions.length})`;
      mentions.push(mention);
      words.push(mention);
    }
    return { markdown, words, mentions };
  }, [content]);

  if (!markdown) return null;
  return (
    <Suspense fallback={<span className='whitespace-pre-wrap'>{words}</span>}>
      <LazyChatMarkdown
        content={markdown}
        isStreaming={isStreaming}
        mentions={mentions}
      />
    </Suspense>
  );
}

interface AssistantEntityMentionProps {
  readonly kind: EntityKind;
  readonly id: string;
  readonly label: string;
}

function AssistantEntityMention({ kind, id }: AssistantEntityMentionProps) {
  const { ref: resolved } = useEntityResolution(kind, id);
  const label = resolved?.label ?? 'Unavailable reference';

  return (
    <EntityChipPopover kind={kind} id={id} label={label} entity={resolved}>
      <EntityMentionSpan kind={kind} label={label} />
    </EntityChipPopover>
  );
}

function AssistantSkillMention({ id }: { readonly id: string }) {
  const label = skillById(id)?.label ?? id;
  return (
    <span
      className='system-b-assistant-skill-mention'
      data-testid='assistant-skill-mention'
    >
      {label}
    </span>
  );
}
