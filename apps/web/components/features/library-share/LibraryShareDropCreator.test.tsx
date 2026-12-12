import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { LibraryShareDropCreator } from './LibraryShareDropCreator';

function renderPanel(
  overrides: Partial<React.ComponentProps<typeof LibraryShareDropCreator>> = {}
) {
  return render(
    <LibraryShareDropCreator
      releaseIds={['release-1', 'release-2']}
      defaultTitle='Story drop'
      open
      onOpenChange={vi.fn()}
      {...overrides}
    />
  );
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe('LibraryShareDropCreator certificate', () => {
  it('renders the open create panel axe-clean', async () => {
    const { container } = renderPanel();

    expect(
      screen.getByTestId('library-share-create-panel')
    ).toBeInTheDocument();
    expect(screen.getByLabelText('Include Comment')).not.toBeChecked();
    expect(screen.getByLabelText('Allow Downloads')).toBeChecked();
    await expectNoA11yViolations(container);
  });

  it('keeps typed input and focus across a parent re-render and Escape', async () => {
    const user = userEvent.setup();
    const { rerender } = renderPanel();
    const title = screen.getByLabelText('Title');

    await user.clear(title);
    await user.type(title, 'Press kit');
    expect(title).toHaveValue('Press kit');
    expect(title).toHaveFocus();

    rerender(
      <LibraryShareDropCreator
        releaseIds={['release-1', 'release-2']}
        defaultTitle='Story drop'
        open
        onOpenChange={vi.fn()}
      />
    );
    expect(title).toHaveValue('Press kit');
    expect(title).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(title).toHaveValue('Press kit');
  });

  it('enables the comment field from the toggle', async () => {
    const user = userEvent.setup();
    const { container } = renderPanel();
    const comment = screen.getByTestId('library-share-comment-input');

    expect(comment).toBeDisabled();
    await user.click(screen.getByLabelText('Include Comment'));
    expect(comment).toBeEnabled();
    await user.type(comment, 'For press review');
    expect(comment).toHaveValue('For press review');
    await expectNoA11yViolations(container);
  });

  it('creates a link from the selected assets', async () => {
    const user = userEvent.setup();
    const fetchMock = vi.fn(async () =>
      Response.json({ shareUrl: 'https://jov.ie/drop/story-share' })
    );
    vi.stubGlobal('fetch', fetchMock);
    renderPanel();

    await user.click(screen.getByTestId('library-share-create-submit'));

    expect(fetchMock).toHaveBeenCalledWith(
      '/api/library/share-drops',
      expect.objectContaining({ method: 'POST' })
    );
    expect(
      await screen.findByTestId('library-share-created-panel')
    ).toBeInTheDocument();
  });
});
