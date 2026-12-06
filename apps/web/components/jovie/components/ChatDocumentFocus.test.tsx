// @vitest-environment jsdom

import { fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { plainTextToRichTextDocument } from '@/lib/rich-text/document';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { renderWithQueryClient } from '@/tests/utils/test-utils';
import { quoteDocumentSelection } from '../utils';
import { ChatDocumentFocus } from './ChatDocumentFocus';

vi.mock('@/components/organisms/RichTextEditor', () => ({
  RichTextEditor: ({
    onChange,
  }: {
    onChange: (change: { content: unknown }) => void;
  }) => (
    <>
      <button
        type='button'
        onClick={() => onChange({ content: { type: 'doc' } })}
      >
        Edit
      </button>
      <p>A new release.</p>
    </>
  ),
}));

afterEach(() => vi.unstubAllGlobals());

it('loads a private Library document, quotes selection and saves the current revision before escape exits', async () => {
  const fetch = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({
        documents: [
          {
            id: 'doc-id',
            title: 'Release announcement',
            kind: 'idea',
            currentRevision: 4,
            content: plainTextToRichTextDocument('A new release.'),
          },
        ],
        nextCursor: null,
      })
    )
    .mockResolvedValueOnce(Response.json({ revision: 5 }));
  vi.stubGlobal('fetch', fetch);
  const onExit = vi.fn();
  const onAsk = vi.fn();

  const { container } = renderWithQueryClient(
    <ChatDocumentFocus open onExit={onExit} onAsk={onAsk} />
  );
  fireEvent.click(
    await screen.findByRole('button', { name: 'Release announcement' })
  );
  expect(screen.queryByRole('button', { name: 'Ask Jovie' })).toBeNull();
  await expectNoA11yViolations(container);
  document
    .getSelection()
    ?.selectAllChildren(screen.getByText('A new release.'));
  fireEvent(document, new Event('selectionchange'));
  fireEvent.click(screen.getByRole('button', { name: 'Ask Jovie' }));
  expect(onAsk).toHaveBeenCalledWith('Release announcement', 'A new release.');
  fireEvent.click(screen.getByRole('button', { name: 'Edit' }));
  fireEvent.keyDown(document, { key: 'Escape' });

  await waitFor(() => expect(onExit).toHaveBeenCalledOnce());
  expect(fetch).toHaveBeenLastCalledWith(
    '/api/library/documents/doc-id',
    expect.objectContaining({
      method: 'PATCH',
      body: JSON.stringify({
        expectedRevision: 4,
        title: 'Release announcement',
        kind: 'idea',
        content: { type: 'doc' },
      }),
    })
  );
});

it('keeps an existing composer draft after a multiline quote', () => {
  expect(
    quoteDocumentSelection(
      'Release',
      'First line\nSecond line',
      'Make this punchier.'
    )
  ).toBe('From “Release”:\n> First line\n> Second line\n\nMake this punchier.');
});

it('offers a retry when the session cannot load documents', async () => {
  vi.stubGlobal(
    'fetch',
    vi
      .fn()
      .mockResolvedValueOnce(Response.json({}, { status: 403 }))
      .mockResolvedValueOnce(Response.json({ documents: [], nextCursor: null }))
  );
  renderWithQueryClient(
    <ChatDocumentFocus open onExit={vi.fn()} onAsk={vi.fn()} />
  );
  expect(
    await screen.findByRole('button', { name: 'Retry Loading Documents' })
  ).toBeVisible();
  expect(screen.getByRole('status')).toHaveTextContent(
    'Your session cannot access documents.'
  );
  fireEvent.click(
    screen.getByRole('button', { name: 'Retry Loading Documents' })
  );
  expect(await screen.findByText('No documents yet.')).toBeVisible();
});
