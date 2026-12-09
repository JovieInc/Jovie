import { describe, expect, it } from 'vitest';

import {
  CHAT_MARKDOWN_STATIC_CONFIG,
  CHAT_MARKDOWN_STREAMING_CONFIG,
  getChatMarkdownStreamdownConfig,
} from '@/lib/markdown/streamdown-config';

describe('getChatMarkdownStreamdownConfig', () => {
  it('enables streaming mode and caret while streaming', () => {
    const config = getChatMarkdownStreamdownConfig(true, 'custom-class');

    expect(config.mode).toBe('streaming');
    expect(config.isAnimating).toBe(true);
    expect(config.caret).toBe('block');
    expect(config.className).toContain('system-b-chat-markdown');
    expect(config.className).toContain('custom-class');
  });

  it('reuses frozen streamdown configs on the hot path', () => {
    expect(getChatMarkdownStreamdownConfig(true)).toBe(
      CHAT_MARKDOWN_STREAMING_CONFIG
    );
    expect(getChatMarkdownStreamdownConfig(false)).toBe(
      CHAT_MARKDOWN_STATIC_CONFIG
    );
  });

  it('uses an inline paragraph renderer only for entity-adjacent prose', () => {
    const config = getChatMarkdownStreamdownConfig(false, undefined, true);

    expect(config.components?.p).toBeDefined();
    expect(config.components?.p).not.toBe(
      CHAT_MARKDOWN_STATIC_CONFIG.components?.p
    );
  });

  it('allows GFM table elements (regression: gh-11948 silent table stripping)', () => {
    const config = getChatMarkdownStreamdownConfig(false);

    const tableElements = ['table', 'thead', 'tbody', 'tr', 'th', 'td'];
    for (const el of tableElements) {
      expect(config.allowedElements).toContain(el);
    }
  });

  it('allows img elements with safe attributes (regression: gh-11948)', () => {
    const config = getChatMarkdownStreamdownConfig(false);

    expect(config.allowedElements).toContain('img');
    expect(config.allowedTags?.img).toEqual(
      expect.arrayContaining(['src', 'alt', 'title'])
    );
  });

  it('allows h5 and h6 headings', () => {
    const config = getChatMarkdownStreamdownConfig(false);

    expect(config.allowedElements).toContain('h5');
    expect(config.allowedElements).toContain('h6');
  });

  it('blocks unsafe protocols from links', () => {
    const config = getChatMarkdownStreamdownConfig(false);

    expect(config.mode).toBe('static');
    expect(
      config.urlTransform?.('javascript:alert(1)', 'href', {} as never)
    ).toBe('');
    expect(config.urlTransform?.('https://jov.ie', 'href', {} as never)).toBe(
      'https://jov.ie'
    );
  });

  it('blocks unsafe protocols from image sources (JOV-16947)', () => {
    const config = getChatMarkdownStreamdownConfig(false);

    expect(
      config.urlTransform?.('javascript:alert(1)', 'src', {} as never)
    ).toBe('');
    expect(
      config.urlTransform?.(
        'data:text/html;base64,PHNjcmlwdD4=',
        'src',
        {} as never
      )
    ).toBe('');
    expect(
      config.urlTransform?.('https://placehold.co/960x540', 'src', {} as never)
    ).toBe('https://placehold.co/960x540');
  });

  it('allows GFM table elements so comparison tables are not silently stripped', () => {
    const config = getChatMarkdownStreamdownConfig(false);
    const tableElements = [
      'table',
      'thead',
      'tbody',
      'tr',
      'td',
      'th',
    ] as const;
    for (const el of tableElements) {
      expect(config.allowedElements, `Expected ${el} to be allowed`).toContain(
        el
      );
    }
  });

  it('allows img element with safe attributes', () => {
    const config = getChatMarkdownStreamdownConfig(false);
    expect(config.allowedElements).toContain('img');
    expect((config.allowedTags as Record<string, string[]>)['img']).toEqual(
      expect.arrayContaining(['src', 'alt'])
    );
  });

  it('keeps h5 and h6 in the static markdown allowlist', () => {
    const config = getChatMarkdownStreamdownConfig(false);
    expect(config.allowedElements).toContain('h5');
    expect(config.allowedElements).toContain('h6');
  });
});
