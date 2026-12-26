import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, it, vi } from 'vitest';
import { DocumentReleasePicker } from './DocumentReleasePicker';

afterEach(() => vi.unstubAllGlobals());

it('moves focus to Release, searches the catalog and saves a keyboard choice', async () => {
  const user = userEvent.setup();
  const releases = Array.from({ length: 12 }, (_, i) => ({
    id: String(i),
    title: `Demo ${i}`,
  }));
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({ releases }))
    .mockResolvedValueOnce(new Response());
  vi.stubGlobal('fetch', request);
  const onChange = vi.fn();
  render(
    <DocumentReleasePicker
      documentId='doc'
      releaseId={null}
      onChange={onChange}
    />
  );
  await user.click(screen.getByRole('button', { name: 'Attach To Release' }));
  const trigger = await screen.findByRole('button', {
    name: 'Release, No release',
  });
  expect(trigger).toHaveFocus();
  await user.keyboard('{Enter}');
  const search = await screen.findByPlaceholderText('Search...');
  await user.type(search, 'Demo 11');
  expect(screen.getAllByRole('menuitemradio')).toHaveLength(1);
  await user.keyboard('{ArrowDown}{Enter}');
  await waitFor(() => expect(onChange).toHaveBeenCalledWith('11'));
});

it('clears a release to null and blocks repeat changes until the save settles', async () => {
  const user = userEvent.setup();
  let finish: (value: Response) => void = () => undefined;
  const pending = new Promise<Response>(resolve => {
    finish = resolve;
  });
  const request = vi
    .fn()
    .mockResolvedValueOnce(
      Response.json({ releases: [{ id: 'r', title: 'Demo' }] })
    )
    .mockReturnValueOnce(pending);
  vi.stubGlobal('fetch', request);
  const onChange = vi.fn();
  render(
    <DocumentReleasePicker documentId='doc' releaseId='r' onChange={onChange} />
  );
  await user.click(screen.getByRole('button', { name: 'Change Release' }));
  const trigger = await screen.findByRole('button', { name: 'Release, Demo' });
  await user.click(trigger);
  await user.click(screen.getByRole('menuitemradio', { name: 'No release' }));
  expect(trigger).toBeDisabled();
  expect(JSON.parse(request.mock.calls[1]?.[1].body)).toEqual({
    documentId: 'doc',
    releaseId: null,
  });
  finish(new Response());
  await waitFor(() => expect(onChange).toHaveBeenCalledWith(null));
  expect(trigger).toBeEnabled();
});
