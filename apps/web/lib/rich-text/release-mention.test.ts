import { describe, expect, it } from 'vitest';
import { richTextDocumentSchema } from './document';
import { richTextDocumentToPlainText } from './extensions';

function docWith(attrs: Record<string, unknown>) {
  return {
    type: 'doc' as const,
    content: [
      {
        type: 'paragraph',
        content: [
          { type: 'text', text: 'Pitch ' },
          { type: 'releaseMention', attrs },
        ],
      },
    ],
  };
}

describe('release mention node', () => {
  it('accepts a mention with real artwork and flattens to @Label in plain text', () => {
    const doc = richTextDocumentSchema.parse(
      docWith({
        releaseId: 'r1',
        label: 'The Deep End',
        artworkUrl: '/img/releases/the-deep-end.jpg',
      })
    );
    expect(richTextDocumentToPlainText(doc)).toBe('Pitch @The Deep End');
  });

  it('accepts a mention without artwork', () => {
    expect(
      richTextDocumentSchema.safeParse(
        docWith({ releaseId: 'r1', label: 'Never Say a Word' })
      ).success
    ).toBe(true);
  });

  it('rejects empty ids or labels and unsafe artwork URLs', () => {
    for (const attrs of [
      { releaseId: '', label: 'X' },
      { releaseId: 'r1', label: '' },
      { releaseId: 'r1', label: 'X', artworkUrl: 'javascript:alert(1)' },
      { releaseId: 'r1', label: 'X', artworkUrl: '//evil.example/x.png' },
      {
        releaseId: 'r1',
        label: 'X',
        artworkUrl: 'http://insecure.example/x.png',
      },
    ]) {
      expect(richTextDocumentSchema.safeParse(docWith(attrs)).success).toBe(
        false
      );
    }
  });
});
