import { describe, expect, it } from 'vitest';
import { formatDocumentMeta } from './document-meta';

describe('formatDocumentMeta', () => {
  it('derives spoken length, words and scenes only from the real text', () => {
    expect(formatDocumentMeta('idea', '')).toBe('0 words');
    expect(
      formatDocumentMeta(
        'script',
        `INT. STUDIO - NIGHT\n${'word '.repeat(146)}`
      )
    ).toBe('~1:00 spoken · 150 words · 1 scene');
    expect(formatDocumentMeta('research', 'one two')).toBe('2 words');
  });
});
