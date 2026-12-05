import { screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { renderWithQueryClient } from '@/tests/utils/test-utils';
import { DocumentVersionStrip } from './DocumentVersionStrip';

afterEach(() => vi.unstubAllGlobals());

describe('DocumentVersionStrip', () => {
  it('lists real revisions and marks the current one', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            revisions: [
              {
                revision: 3,
                title: 'T',
                createdAt: '2026-12-05T00:00:00.000Z',
              },
              {
                revision: 2,
                title: 'T',
                createdAt: '2026-12-04T00:00:00.000Z',
              },
              {
                revision: 1,
                title: 'T',
                createdAt: '2026-12-03T00:00:00.000Z',
              },
            ],
          })
        )
      )
    );
    renderWithQueryClient(
      <DocumentVersionStrip documentId='doc-1' currentRevision={3} />
    );
    const strip = await screen.findByTestId('document-version-strip');
    expect(strip.querySelectorAll('li')).toHaveLength(3);
    expect(strip.querySelector('[aria-current="step"]')).toHaveTextContent(
      'R3'
    );
  });

  it('renders nothing for a first revision without fetching', () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);
    const { container } = renderWithQueryClient(
      <DocumentVersionStrip documentId='doc-1' currentRevision={1} />
    );
    expect(container).toBeEmptyDOMElement();
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('renders nothing when the history cannot load', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('offline')));
    const { container } = renderWithQueryClient(
      <DocumentVersionStrip documentId='doc-1' currentRevision={4} />
    );
    await waitFor(() => expect(fetch).toHaveBeenCalled());
    expect(container).toBeEmptyDOMElement();
  });
});
