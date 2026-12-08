import { CHAT_MARKDOC_TAGS } from '@jovie/action-contracts/chat-markdoc';
import { describe, expect, it } from 'vitest';
import {
  CHAT_MARKDOWN_STATIC_CONFIG,
  CHAT_MARKDOWN_STREAMING_CONFIG,
} from '@/lib/markdown/streamdown-config';
import { resolveChatMarkdoc } from './markdoc';

describe('assistant Markdoc', () => {
  it('resolves the registry example to the existing entity wire format', () => {
    const tag =
      '{% entity ' + CHAT_MARKDOC_TAGS.entity.exampleAttributes + ' /%}';
    expect(resolveChatMarkdoc('Before ' + tag + ' after', false)).toEqual({
      markdown: 'Before @release:release_id[] after',
      invalidTagCount: 0,
    });
  });

  it('keeps fallback Markdown in the existing HTML and URL sanitization path', () => {
    const markdown = '**hello** <img onerror=x> [link](javascript:alert)';
    expect(
      resolveChatMarkdoc('{% foo %}' + markdown + '{% /foo %}', false)
    ).toEqual({
      markdown,
      invalidTagCount: 0,
    });
    for (const config of [
      CHAT_MARKDOWN_STATIC_CONFIG,
      CHAT_MARKDOWN_STREAMING_CONFIG,
    ]) {
      expect(config.skipHtml).toBe(true);
      expect(
        config.urlTransform?.('javascript:alert(1)', 'href', {
          type: 'element',
          tagName: 'a',
          properties: {},
          children: [],
        })
      ).toBe('');
      expect(
        config.urlTransform?.('data:text/html,unsafe', 'src', {
          type: 'element',
          tagName: 'img',
          properties: {},
          children: [],
        })
      ).toBe('');
    }
  });

  it.each([
    '{% entity kind="release" id="javascript:unsafe" /%}',
    '{% entity kind="release" id="valid" href="data:unsafe" /%}',
    '{% entity kind="release" id="one" id="two" /%}',
    '{% entity kind="release" id /%}',
  ])(
    'drops invalid tag attributes and records one warning event per reply',
    tag => {
      expect(resolveChatMarkdoc('Before ' + tag + ' after', false)).toEqual({
        markdown: 'Before  after',
        invalidTagCount: 1,
      });
    }
  );

  it('hides every partial marker when streamed character by character', () => {
    const tag = '{% entity kind="release" id="release_id" /%}';
    for (let length = 0; length < tag.length; length++) {
      expect(
        resolveChatMarkdoc('Before ' + tag.slice(0, length), true)
      ).toEqual({
        markdown: 'Before ',
        invalidTagCount: 0,
      });
    }
  });
});
