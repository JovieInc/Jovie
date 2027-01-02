import { act, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { readDocumentDraft } from '@/lib/creator-documents/types';
import { expectFlatState } from '@/tests/utils/flat-state';
import { setupMenuInteractions } from '@/tests/utils/menu-interactions';
import { CreatorDocumentsWorkspace } from './CreatorDocumentsWorkspace';
import { document as note } from './creator-document-test-fixture';

vi.mock('next/navigation', () => ({
  useRouter: () => ({ refresh: vi.fn() }),
}));

vi.mock('@/components/organisms/RichTextEditor', () => ({
  RichTextEditor: () => null,
}));

setupMenuInteractions();

const button = (name: string) => screen.getByRole('button', { name });
const title = () => screen.getByLabelText('Document Title');
const setTitle = (value: string) =>
  fireEvent.change(title(), { target: { value } });
const props = {
  creatorProfileId: 'north-pier',
  initialDocuments: [note],
  initialDocumentId: note.id,
};
const request = vi.fn<typeof fetch>();
const payload = (index: number) =>
  JSON.parse(String(request.mock.calls[index]?.[1]?.body));

beforeEach(() => {
  vi.stubGlobal('fetch', request.mockReset());
});

afterEach(() => {
  sessionStorage.clear();
  vi.unstubAllGlobals();
});

it('does not announce an empty library while the first page is pending', async () => {
  const page = Promise.withResolvers<Response>();
  request.mockReturnValueOnce(page.promise);
  render(
    <CreatorDocumentsWorkspace
      creatorProfileId={props.creatorProfileId}
      initialDocuments={[]}
      initialLoadFailed
    />
  );
  expectFlatState(screen.getByRole('alert'));
  fireEvent.click(button('Retry'));
  expect(screen.getByRole('status')).toHaveAccessibleName('');
  expect(screen.getByRole('status')).toHaveTextContent('Loading documents');
  expectFlatState(screen.getByRole('status'));
  expect(screen.queryByRole('button', { name: 'Save Idea' })).toBeNull();
  await act(async () => {
    page.resolve(Response.json({ documents: [], nextCursor: null }));
  });
  expect(screen.getByText('Write your first idea')).toBeVisible();
  expect(screen.queryByText('Select a document to start editing.')).toBeNull();
  expectFlatState(screen.getByRole('region', { name: 'Documents List' }));
  fireEvent.click(button('Save Idea'));
  expect(screen.getByLabelText('Idea Title')).toHaveFocus();
  expect(screen.queryByText('Write your first idea')).toBeNull();
  fireEvent.click(button('Save Privately'));
  expect(screen.getByLabelText('Idea Title')).toHaveFocus();
  fireEvent.change(screen.getByLabelText('Idea Title'), {
    target: { value: 'North Pier' },
  });
  fireEvent.click(button('Save Privately'));
  expect(screen.getByLabelText('Idea Details')).toHaveFocus();
  expect(request).toHaveBeenCalledTimes(1);
});

it('retries the same older page without replacing the selected document', async () => {
  request
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(
      Response.json({
        documents: [note, { ...note, id: 'older', title: 'At low tide' }],
        nextCursor: null,
      })
    );
  render(
    <CreatorDocumentsWorkspace {...props} initialNextCursor='next/document=' />
  );
  setTitle('Still editing');
  fireEvent.click(button('Load Older Documents'));
  fireEvent.click(await screen.findByRole('button', { name: 'Retry' }));
  expect(await screen.findByText('At low tide')).toBeVisible();
  expect(request.mock.calls.map(([url]) => url)).toEqual([
    '/api/library/documents?cursor=next%2Fdocument%3D',
    '/api/library/documents?cursor=next%2Fdocument%3D',
  ]);
  expect(title()).toHaveValue('Still editing');
  expect(screen.getByText(note.title)).toBeVisible();
});

it('opens only a confirmed private idea, preserving the key and inputs through retry', async () => {
  const onCreated = vi.fn();
  request
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({ documentId: note.id }));
  render(
    <CreatorDocumentsWorkspace
      creatorProfileId={props.creatorProfileId}
      initialDocuments={[]}
      onCreated={onCreated}
    />
  );
  fireEvent.click(button('Save Idea'));
  const idea = screen.getByLabelText('Idea Title');
  fireEvent.change(idea, { target: { value: 'First\nferry' } });
  fireEvent.keyDown(idea, { key: 'Enter' });
  const details = screen.getByLabelText('Idea Details');
  expect(details).toHaveFocus();
  fireEvent.change(details, { target: { value: 'Record room tone.' } });
  fireEvent.click(button('Save Privately'));
  const retry = await screen.findByRole('button', {
    name: 'Retry Private Save',
  });
  expect(onCreated).not.toHaveBeenCalled();
  expect(idea).toHaveValue('First ferry');
  expect(details).toHaveValue('Record room tone.');
  fireEvent.click(retry);
  await screen.findByText('Write your first idea');
  expect(payload(0)).toEqual(payload(1));
  expect(onCreated).toHaveBeenCalledExactlyOnceWith(note.id);
  expect(sessionStorage.length).toBe(0);
});

it('keeps a failed revision editable and retries the same draft from the keyboard', async () => {
  request
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ revision: 2 }));
  render(<CreatorDocumentsWorkspace {...props} />);
  setTitle('Pier\n\nnotes');
  expect(title()).toHaveValue('Pier notes');
  fireEvent.keyDown(title(), { key: 's', metaKey: true });
  const retry = await screen.findByRole('button', { name: 'Retry Save' });
  expect(retry).toHaveAccessibleDescription(
    'Not saved. Your edits are still here.'
  );
  expect(readDocumentDraft(note.id).edit?.title).toBe('Pier notes');
  expect(title()).toHaveValue('Pier notes');
  fireEvent.keyDown(title(), { key: 's', ctrlKey: true });
  await screen.findByText('Saved as a new revision');
  expect(payload(1)).toEqual(payload(0));
  expect(payload(1).expectedRevision).toBe(1);
  expect(readDocumentDraft(note.id).edit).toBeNull();
  const list = screen.getByRole('region', { name: 'Documents List' });
  expect(within(list).getByText('Pier notes')).toBeVisible();
  expect(within(list).getByText('R2')).toBeVisible();
});

it('keeps the next draft on the acknowledged revision across a type change and remount', async () => {
  const user = userEvent.setup();
  const first = Promise.withResolvers<Response>();
  request
    .mockReturnValueOnce(first.promise)
    .mockResolvedValueOnce(Response.json({ revision: 3 }));
  const workspace = render(<CreatorDocumentsWorkspace {...props} />);
  await user.click(screen.getByLabelText('Document Type'));
  await user.click(screen.getByRole('option', { name: 'Research' }));
  fireEvent.click(button('Save Revision'));
  setTitle('Newer notes');
  expect(button('Save Revision')).toBeDisabled();
  fireEvent.keyDown(title(), { key: 's', metaKey: true });
  expect(request).toHaveBeenCalledOnce();
  await act(async () => {
    first.resolve(Response.json({ revision: 2 }));
  });
  expect(title()).toHaveValue('Newer notes');
  expect(screen.getByText('Unsaved changes')).toBeVisible();
  expect(readDocumentDraft(note.id).edit).toMatchObject({
    baseRevision: 2,
    title: 'Newer notes',
    kind: 'research',
  });
  workspace.unmount();
  render(
    <CreatorDocumentsWorkspace
      {...props}
      initialDocuments={[{ ...note, kind: 'research', currentRevision: 2 }]}
    />
  );
  fireEvent.click(button('Save Revision'));
  await screen.findByText('Saved as a new revision');
  expect(payload(1)).toMatchObject({
    expectedRevision: 2,
    title: 'Newer notes',
  });
});

it('does not treat a stale revision as a retryable failure or an empty reply as success', async () => {
  request
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(new Response(null, { status: 409 }));
  render(<CreatorDocumentsWorkspace {...props} />);
  setTitle('Local only');
  fireEvent.click(button('Save Revision'));
  fireEvent.click(await screen.findByRole('button', { name: 'Retry Save' }));
  await screen.findByText('Revision changed. Reload before continuing.');
  setTitle('Still local');
  fireEvent.keyDown(title(), { key: 's', metaKey: true });
  expect(request).toHaveBeenCalledTimes(2);
  expect(screen.queryByRole('button', { name: 'Retry Save' })).toBeNull();
  expect(readDocumentDraft(note.id).edit).toMatchObject({
    title: 'Still local',
    baseRevision: 1,
  });
});
