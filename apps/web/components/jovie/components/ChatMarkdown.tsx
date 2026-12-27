'use client';
// @coverage-via apps/web/components/jovie/components/SourceEvidence.test.tsx

import {
  createContext,
  createElement,
  memo,
  type ReactNode,
  useContext,
  useEffect,
  useState,
} from 'react';
import { type Components, Streamdown } from 'streamdown';
import { getChatMarkdownStreamdownConfig } from '@/lib/markdown/streamdown-config';
import { replyMarkdown } from './reply-markdown';

const MentionNodes = createContext<readonly ReactNode[]>([]);

/** Draws `[…](#mention-N)` as the Nth mention, and any other link as before. */
function withMentions(components: Components = {}): Components {
  const Anchor = components.a ?? 'a';
  const MentionOrAnchor: NonNullable<Components['a']> = ({
    node: _node,
    ...props
  }) => {
    const mentions = useContext(MentionNodes);
    const index = /^#mention-(\d+)$/.exec(String(props.href ?? ''))?.[1];
    return index && mentions.length > 0
      ? (mentions[Number(index)] ?? null)
      : createElement(Anchor, props);
  };
  return { ...components, a: MentionOrAnchor };
}

const MENTION_COMPONENTS = withMentions();
let sourceMarkdownComponents: Promise<Components> | null = null;

function loadSourceMarkdownComponents(): Promise<Components> {
  sourceMarkdownComponents ??= import('./SourceEvidence').then(module =>
    withMentions(module.SOURCE_MARKDOWN_COMPONENTS)
  );
  return sourceMarkdownComponents;
}

interface ChatMarkdownProps {
  readonly content: string;
  readonly className?: string;
  readonly isStreaming?: boolean;
  /** Drawn in place of the `[…](#mention-N)` links in `content`. */
  readonly mentions?: readonly ReactNode[];
  /** Optional Streamdown component overrides (e.g. owned `img` rendering). */
  readonly components?: Components;
}

const NO_MENTIONS: readonly ReactNode[] = [];

/**
 * Renders chat markdown with streamdown's streaming-safe parser and sanitization.
 */
export const ChatMarkdown = memo(function ChatMarkdown({
  content,
  className,
  isStreaming = false,
  mentions = NO_MENTIONS,
  components: componentOverrides,
}: ChatMarkdownProps) {
  const [sources, setSources] = useState<Components | null>(null);
  useEffect(() => {
    let cancelled = false;
    void loadSourceMarkdownComponents().then(loaded => {
      if (!cancelled) setSources(loaded);
    });
    return () => {
      cancelled = true;
    };
  }, []);
  // A short plain prefix needs neither the Markdown parser nor source
  // components on the first paint. Hand off as soon as syntax arrives.
  if (
    isStreaming &&
    !componentOverrides &&
    mentions.length === 0 &&
    content.length <= 64 &&
    /^[\p{L}\p{M}\p{N} ',’]+$/u.test(content)
  ) {
    return (
      <div
        className={getChatMarkdownStreamdownConfig(true, className).className}
      >
        <p>{content}</p>
      </div>
    );
  }
  const components =
    componentOverrides ??
    sources ??
    (mentions.length > 0 ? MENTION_COMPONENTS : undefined);
  return (
    <div
      className='contents'
      data-source-markdown={sources ? 'ready' : 'pending'}
    >
      <MentionNodes value={mentions}>
        <Streamdown
          key={componentOverrides || sources ? 'custom' : 'plain'}
          {...getChatMarkdownStreamdownConfig(isStreaming, className)}
          {...(components ? { components } : {})}
        >
          {replyMarkdown(content)}
        </Streamdown>
      </MentionNodes>
    </div>
  );
});
