import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { ReleaseDocumentsPanel } from './ReleaseDocumentsPanel';

const { push } = vi.hoisted(() => ({ push: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push }) }));

afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('lists a release document and creates a new one in the same release', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({
        documents: [
          {
            id: 'older',
            title: 'Release notes',
            kind: 'idea',
            stage: 'private_draft',
          },
        ],
      }),
    })
    .mockResolvedValueOnce({
      ok: true,
      json: async () => ({ documentId: 'new' }),
    });
  vi.stubGlobal('fetch', request);
  render(
    <QueryClientProvider client={new QueryClient()}>
      <ReleaseDocumentsPanel profileId='profile-one' releaseId='release-one' />
    </QueryClientProvider>
  );

  expect(
    await screen.findByRole('link', { name: 'Release notes' })
  ).toHaveAttribute('href', '/app/library?document=older');
  expect(screen.getByText('idea · private draft')).toBeVisible();
  fireEvent.click(screen.getByRole('button', { name: 'New Document' }));
  fireEvent.change(screen.getByLabelText('Title'), {
    target: { value: 'Another draft' },
  });
  fireEvent.change(screen.getByLabelText('Idea'), {
    target: { value: 'A first pass' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Create Document' }));

  await waitFor(() =>
    expect(push).toHaveBeenCalledWith('/app/library?document=new')
  );
  expect(request.mock.calls[0]?.[0]).toBe(
    '/api/library/documents/releases?releaseId=release-one'
  );
  expect(JSON.parse(request.mock.calls[1]?.[1].body)).toMatchObject({
    releaseId: 'release-one',
    title: 'Another draft',
    body: 'A first pass',
  });
});
