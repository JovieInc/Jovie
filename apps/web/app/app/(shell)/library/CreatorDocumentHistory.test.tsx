import { fireEvent, render, screen } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { CreatorDocumentHistory } from './CreatorDocumentHistory';
import { document } from './creator-document-test-fixture';

afterEach(() => vi.unstubAllGlobals());

it('lists who made each version and restores the chosen historical revision', async () => {
  vi.stubGlobal(
    'fetch',
    vi.fn().mockResolvedValue(
      Response.json({
        revisions: [
          {
            revision: 2,
            title: 'Latest title',
            authorKind: 'creator',
            createdAt: document.updatedAt,
          },
          {
            revision: 1,
            title: 'Original idea',
            authorKind: 'jovie',
            createdAt: document.updatedAt,
          },
        ],
        nextBefore: null,
      })
    )
  );
  const restore = vi.fn().mockResolvedValue(undefined);
  render(
    <CreatorDocumentHistory
      currentRevision={2}
      documentId={document.id}
      restoreDisabled={false}
      onRestore={restore}
      onBack={vi.fn()}
    />
  );
  expect(await screen.findByText(/R1 · Jovie/)).toBeInTheDocument();
  expect(screen.getByText(/R2 · Creator/)).toBeInTheDocument();
  expect(screen.getByText('Current')).toBeInTheDocument();
  expect(
    screen.queryByRole('button', { name: 'Restore version 2' })
  ).toBeNull();
  fireEvent.click(screen.getByRole('button', { name: 'Restore version 1' }));
  expect(restore).toHaveBeenCalledWith(1);
});
