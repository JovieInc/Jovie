import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { ReleaseLyricsSection } from './ReleaseLyricsSection';

function renderEditor(lyrics = 'Verse one') {
  const onSaveLyrics = vi.fn(() => Promise.resolve());
  const onFormatLyrics = vi.fn(() => Promise.resolve([]));
  const view = render(
    <ReleaseLyricsSection
      releaseId='rel-1'
      lyrics={lyrics}
      isEditable
      onSaveLyrics={onSaveLyrics}
      onFormatLyrics={onFormatLyrics}
    />
  );
  return { ...view, onSaveLyrics, onFormatLyrics };
}

describe('ReleaseLyricsSection', () => {
  it('keeps typed lyrics across a parent rerender and has no axe violations', async () => {
    const user = userEvent.setup();
    const { container, rerender, onSaveLyrics, onFormatLyrics } =
      renderEditor();

    const editor = screen.getByPlaceholderText('Paste your lyrics here');
    await user.type(editor, ' two');
    expect(editor).toHaveValue('Verse one two');
    expect(editor).toHaveFocus();

    rerender(
      <ReleaseLyricsSection
        releaseId='rel-1'
        lyrics='Verse one'
        isEditable
        onSaveLyrics={onSaveLyrics}
        onFormatLyrics={onFormatLyrics}
      />
    );

    expect(editor).toHaveValue('Verse one two');
    await expectNoA11yViolations(container);
  });

  it('renders a disabled editor when the release is not editable', async () => {
    const { container } = render(
      <ReleaseLyricsSection releaseId='rel-1' lyrics='' isEditable={false} />
    );

    expect(
      screen.getByPlaceholderText('Paste your lyrics here')
    ).toBeDisabled();
    await expectNoA11yViolations(container);
  });
});
