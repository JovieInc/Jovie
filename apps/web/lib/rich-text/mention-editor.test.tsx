// @vitest-environment jsdom

import { render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { RichTextEditor } from '@/components/organisms/RichTextEditor';
import { type MentionAttributes, richTextDocumentSchema } from './document';
import { richTextDocumentToPlainText } from './extensions';
import { searchMentions } from './mention-editor';

const release = {
  kind: 'release',
  id: 'release-1',
  label: 'Night Drive',
} as const;
const dsp = { kind: 'dsp', id: 'apple_music', label: 'Apple Music' } as const;
const content = {
  type: 'doc',
  content: [
    {
      type: 'paragraph',
      content: [{ type: 'entityMention', attrs: release }],
    },
  ],
} as const;

describe('document mentions', () => {
  it('searches across categories and matches multi-word names case-insensitively', () => {
    expect(searchMentions([release, dsp], '')).toEqual([release, dsp]);
    expect(searchMentions([release, dsp], 'APPLE mus')).toEqual([dsp]);
    expect(searchMentions([release, dsp], 'release drive')).toEqual([release]);
    expect(searchMentions([release, dsp], 'spotify')).toEqual([]);
  });

  it('retains a validated fallback label in the saved document and plain text', () => {
    const saved = richTextDocumentSchema.parse(content);
    expect(richTextDocumentToPlainText(saved)).toBe('Night Drive');
    expect(
      richTextDocumentSchema.safeParse({
        type: 'doc',
        content: [
          { type: 'entityMention', attrs: { ...release, kind: 'unknown' } },
        ],
      }).success
    ).toBe(false);
  });

  it('renders the current title and falls back to muted text when removed', async () => {
    const onChange = vi.fn();
    const onOpen = vi.fn();
    const saved = richTextDocumentSchema.parse(content);
    const editor = (entities: readonly MentionAttributes[]) => (
      <RichTextEditor
        content={saved}
        onChange={onChange}
        ariaLabel='Document content'
        mentions={{ entities, onOpen }}
      />
    );
    const { rerender } = render(editor([release]));
    await screen.findByRole('button', { name: 'Night Drive' });

    const renamed = { ...release, label: 'Midnight Drive' };
    rerender(editor([renamed]));
    const chip = await screen.findByRole('button', { name: 'Midnight Drive' });
    chip.click();
    expect(onOpen).toHaveBeenCalledWith(renamed);

    rerender(editor([]));
    expect(await screen.findByText('Night Drive')).toHaveClass(
      'text-secondary-token'
    );
    expect(screen.queryByRole('button', { name: /Drive/ })).toBeNull();
    expect(onChange).not.toHaveBeenCalled();
  });
});
