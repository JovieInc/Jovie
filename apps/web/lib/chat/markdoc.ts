import { CHAT_MARKDOC_TAGS } from '@jovie/action-contracts/chat-markdoc';
import { parseTags } from '@markdoc/markdoc';

import { serializeEntity } from './tokens';

export function resolveChatMarkdoc(
  content: string,
  isStreaming: boolean
): {
  readonly markdown: string;
  readonly invalidTagCount: number;
} {
  let markdown = '';
  let cursor = 0;
  let invalidTagCount = 0;
  const openTags: string[] = [];

  for (const token of parseTags(content)) {
    if (
      token.type === 'text' ||
      token.start === undefined ||
      token.end === undefined
    ) {
      continue;
    }
    markdown += preservePlainText(content.slice(cursor, token.start));
    cursor = token.end + 1;

    const name: unknown = token.meta?.tag;
    if (token.type === 'tag_close') {
      const matchingOpen =
        typeof name === 'string' ? openTags.lastIndexOf(name) : -1;
      if (matchingOpen >= 0) openTags.length = matchingOpen;
      continue;
    }

    const tag =
      typeof name === 'string' && Object.hasOwn(CHAT_MARKDOC_TAGS, name)
        ? CHAT_MARKDOC_TAGS[name as keyof typeof CHAT_MARKDOC_TAGS]
        : undefined;
    if (
      tag?.renderer === 'entity' &&
      token.type === 'tag' &&
      openTags.length === 0
    ) {
      const entries: { name: string; value: unknown }[] =
        token.meta?.attributes ?? [];
      const attributes = Object.fromEntries(
        entries.map(({ name, value }) => [name, value])
      );
      const parsed = tag.attributes.safeParse(attributes);
      if (parsed.success && Object.keys(attributes).length === entries.length) {
        markdown += serializeEntity({ ...parsed.data, label: '' });
        continue;
      }
    }
    if (tag || token.type === 'error') invalidTagCount++;
    if (token.type === 'tag_open' && typeof name === 'string')
      openTags.push(name);
  }

  let tail = preservePlainText(content.slice(cursor));
  if (isStreaming && tail.endsWith('{')) tail = tail.slice(0, -1);
  return { markdown: markdown + tail, invalidTagCount };
}

/** Complete delimiters are handled by Markdoc. Hide an incomplete delimiter. */
function preservePlainText(text: string): string {
  const incompleteStart = text.indexOf('{%');
  return incompleteStart === -1 ? text : text.slice(0, incompleteStart);
}
