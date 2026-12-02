// @vitest-environment jsdom
import {
  act,
  fireEvent,
  render,
  screen,
  waitFor,
} from '@testing-library/react';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { PrivatePromotionForm } from './PrivatePromotionForm';

const { navigate } = vi.hoisted(() => ({ navigate: vi.fn() }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ push: navigate }) }));
vi.mock('@jovie/ui', () => ({ Button: 'button' }));

const promotionProps = {
  userId: 'actor',
  profileId: 'owner',
  releaseId: 'selected-work',
  title: 'Same title',
  context: {
    phase: 'released' as const,
    destination: 'https://example.test/selected',
  },
};

function editPreview(caption = 'An edited private caption') {
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'The creator’s own detail' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
  fireEvent.change(screen.getByLabelText('Edit your caption'), {
    target: { value: caption },
  });
}

beforeEach(() => {
  navigate.mockClear();
  globalThis.sessionStorage.clear();
  vi.spyOn(globalThis.crypto, 'randomUUID').mockReturnValue(
    'd0c464f0-9cea-4ede-8ce2-6426ca514b2e'
  );
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

it('saves edited copy for the exact selected work and reopens the returned private document', async () => {
  navigate.mockClear();
  const request = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ documentId: 'persisted-draft' }));
  vi.stubGlobal('fetch', request);
  render(
    <PrivatePromotionForm
      userId='actor'
      profileId='owner'
      releaseId='selected-work'
      title='Same title'
      context={{
        phase: 'released',
        destination: 'https://example.test/selected',
      }}
    />
  );
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'The creator’s own detail' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
  const copy = screen.getByRole('textbox');
  expect((copy as HTMLTextAreaElement).value).toContain(
    'https://example.test/selected'
  );
  fireEvent.change(copy, { target: { value: 'An edited private caption' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save private draft' }));
  await screen.findByRole('alert');
  expect(navigate).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Save private draft' }));
  await waitFor(() =>
    expect(navigate).toHaveBeenCalledWith(
      '/app/library?document=persisted-draft'
    )
  );
  const [url, options] = request.mock.calls[0];
  expect(url).toBe('/api/library/documents');
  expect(JSON.parse(options.body)).toMatchObject({
    body: 'An edited private caption',
    catalogSelection: { profileId: 'owner', releaseId: 'selected-work' },
  });
  expect(request.mock.calls[1][1].body).toEqual(options.body);
});

it('restores an uncertain save after auth-return remount and reconciles the exact same capture', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 401 }))
    .mockResolvedValueOnce(Response.json({ documentId: 'persisted-draft' }));
  vi.stubGlobal('fetch', request);
  const firstMount = render(<PrivatePromotionForm {...promotionProps} />);
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'The original creative detail' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
  fireEvent.change(screen.getByLabelText('Edit your caption'), {
    target: { value: 'My exact edited caption\nwith a second line.' },
  });
  fireEvent.click(screen.getByRole('button', { name: 'Save private draft' }));
  await screen.findByRole('alert');
  const firstBody = request.mock.calls[0][1].body;

  firstMount.unmount();
  render(
    <PrivatePromotionForm {...promotionProps} title='Updated source title' />
  );

  const restored = screen.getByLabelText('Edit your caption');
  expect(restored).toHaveValue('My exact edited caption\nwith a second line.');
  expect(restored).toBeDisabled();
  fireEvent.click(screen.getByRole('button', { name: 'Save private draft' }));
  await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
  expect(request.mock.calls[1][1].body).toEqual(firstBody);
  await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
  expect(globalThis.sessionStorage.length).toBe(0);
});

it('restores an unsaved angle and then an editable preview without making a request', () => {
  const request = vi.fn();
  vi.stubGlobal('fetch', request);
  const angleMount = render(<PrivatePromotionForm {...promotionProps} />);
  fireEvent.change(screen.getByRole('textbox'), {
    target: { value: 'Keep this creative detail exactly.' },
  });
  angleMount.unmount();

  const previewMount = render(<PrivatePromotionForm {...promotionProps} />);
  expect(screen.getByRole('textbox')).toHaveValue(
    'Keep this creative detail exactly.'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Preview' }));
  fireEvent.change(screen.getByLabelText('Edit your caption'), {
    target: { value: 'My edited copy\nwith spacing kept.' },
  });
  previewMount.unmount();

  render(<PrivatePromotionForm {...promotionProps} />);
  expect(screen.getByLabelText('Edit your caption')).toHaveValue(
    'My edited copy\nwith spacing kept.'
  );
  expect(screen.getByLabelText('Edit your caption')).toBeEnabled();
  expect(request).not.toHaveBeenCalled();
});

it('allows correcting a caption rejected before persistence instead of locking the rejected request', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 400 }))
    .mockResolvedValueOnce(Response.json({ documentId: 'corrected-draft' }));
  vi.stubGlobal('fetch', request);
  render(<PrivatePromotionForm {...promotionProps} />);
  editPreview('A caption the server rejects');
  fireEvent.click(screen.getByRole('button', { name: 'Save private draft' }));
  await screen.findByRole('alert');
  const caption = screen.getByLabelText('Edit your caption');
  expect(caption).toBeEnabled();
  fireEvent.change(caption, { target: { value: 'The corrected caption' } });
  fireEvent.click(screen.getByRole('button', { name: 'Save private draft' }));
  await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
  expect(JSON.parse(request.mock.calls[1][1].body).body).toBe(
    'The corrected caption'
  );
});

it('keeps unavailable-source copy selectable and offers a working source choice', async () => {
  const request = vi
    .fn()
    .mockResolvedValue(new Response(null, { status: 404 }));
  vi.stubGlobal('fetch', request);
  render(<PrivatePromotionForm {...promotionProps} />);
  editPreview('Keep this caption when its source disappears');
  fireEvent.click(screen.getByRole('button', { name: 'Save private draft' }));
  await screen.findByRole('alert');
  const caption = screen.getByLabelText('Edit your caption');
  expect(caption).toBeEnabled();
  expect(caption).toHaveValue('Keep this caption when its source disappears');
  expect(caption).toHaveAttribute('readonly');
  expect(
    screen.queryByRole('button', { name: 'Save private draft' })
  ).not.toBeInTheDocument();
  fireEvent.click(
    screen.getByRole('button', { name: 'Choose Another Release' })
  );
  expect(navigate).toHaveBeenCalledWith('/app/library?preset=releases');
  expect(request).toHaveBeenCalledOnce();
});

it.each(['userId', 'profileId', 'releaseId'] as const)(
  'isolates cached and mounted work when %s changes',
  field => {
    const view = render(<PrivatePromotionForm {...promotionProps} />);
    editPreview('Private work for the original scope');

    view.rerender(
      <PrivatePromotionForm
        {...promotionProps}
        {...{ [field]: `different-${field}` }}
      />
    );
    expect(screen.getByRole('textbox')).toHaveValue('');
    expect(
      screen.queryByLabelText('Edit your caption')
    ).not.toBeInTheDocument();
    fireEvent.change(screen.getByRole('textbox'), {
      target: { value: 'The other scope’s separate work' },
    });

    view.rerender(<PrivatePromotionForm {...promotionProps} />);
    expect(screen.getByLabelText('Edit your caption')).toHaveValue(
      'Private work for the original scope'
    );
  }
);

it.each([
  ['invalid JSON', () => '{'],
  [
    'unknown version',
    (draft: Record<string, unknown>) =>
      JSON.stringify({ ...draft, version: 2 }),
  ],
  [
    'foreign scope',
    (draft: Record<string, unknown>) =>
      JSON.stringify({ ...draft, scope: 'another-actor' }),
  ],
  [
    'invalid caption',
    (draft: Record<string, unknown>) => JSON.stringify({ ...draft, copy: {} }),
  ],
  [
    'invalid capture',
    (draft: Record<string, unknown>) =>
      JSON.stringify({
        ...draft,
        capture: { key: null, title: 'Private draft' },
      }),
  ],
  ['oversized payload', () => 'x'.repeat(2_000_000)],
] as const)('does not restore %s recovery data', (_label, corrupt) => {
  const view = render(<PrivatePromotionForm {...promotionProps} />);
  editPreview('Private cached work');
  const key = globalThis.sessionStorage.key(0)!;
  const cached = JSON.parse(globalThis.sessionStorage.getItem(key)!);
  view.unmount();
  globalThis.sessionStorage.setItem(key, corrupt(cached));

  render(<PrivatePromotionForm {...promotionProps} />);
  expect(screen.getByRole('textbox')).toHaveValue('');
  expect(screen.queryByLabelText('Edit your caption')).not.toBeInTheDocument();
});

it('retains an interrupted in-flight capture and suppresses duplicate submission', async () => {
  let finishFirst: (response: Response) => void = () => undefined;
  const request = vi
    .fn()
    .mockImplementationOnce(
      () =>
        new Promise<Response>(resolve => {
          finishFirst = resolve;
        })
    )
    .mockResolvedValueOnce(Response.json({ documentId: 'persisted-draft' }));
  vi.stubGlobal('fetch', request);
  const firstMount = render(<PrivatePromotionForm {...promotionProps} />);
  editPreview();
  const save = screen.getByRole('button', { name: 'Save private draft' });
  fireEvent.click(save);
  fireEvent.click(save);
  expect(request).toHaveBeenCalledOnce();
  const firstBody = request.mock.calls[0][1].body;
  firstMount.unmount();

  render(<PrivatePromotionForm {...promotionProps} />);
  expect(screen.getByLabelText('Edit your caption')).toBeDisabled();
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Retry this same caption'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save private draft' }));
  await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
  expect(request.mock.calls[1][1].body).toEqual(firstBody);
  await act(async () => {
    finishFirst(Response.json({ documentId: 'persisted-draft' }));
  });
  expect(navigate).toHaveBeenCalledOnce();
});

it('keeps the same capture after an unconfirmed success response and clears it only on confirmation', async () => {
  const request = vi
    .fn()
    .mockResolvedValueOnce(Response.json({}))
    .mockResolvedValueOnce(Response.json({ documentId: 'persisted-draft' }));
  vi.stubGlobal('fetch', request);
  const view = render(<PrivatePromotionForm {...promotionProps} />);
  editPreview();
  fireEvent.click(screen.getByRole('button', { name: 'Save private draft' }));
  await screen.findByRole('alert');
  expect(navigate).not.toHaveBeenCalled();
  expect(globalThis.sessionStorage.length).toBe(1);
  fireEvent.click(screen.getByRole('button', { name: 'Save private draft' }));
  await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
  expect(request.mock.calls[1][1].body).toEqual(request.mock.calls[0][1].body);
  view.unmount();

  render(<PrivatePromotionForm {...promotionProps} />);
  expect(screen.getByRole('textbox')).toHaveValue('');
});

it('keeps in-memory work and same-key retries usable when browser storage is denied', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new DOMException('Storage denied', 'SecurityError');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new DOMException('Storage denied', 'SecurityError');
  });
  const request = vi
    .fn()
    .mockResolvedValueOnce(new Response(null, { status: 503 }))
    .mockResolvedValueOnce(Response.json({ documentId: 'persisted-draft' }));
  vi.stubGlobal('fetch', request);
  render(<PrivatePromotionForm {...promotionProps} />);
  expect(
    screen.getByText(/could not keep a recovery copy/)
  ).toBeInTheDocument();
  editPreview('Still usable in this tab');
  fireEvent.click(screen.getByRole('button', { name: 'Save private draft' }));
  await screen.findByRole('alert');
  expect(screen.getByLabelText('Edit your caption')).toHaveValue(
    'Still usable in this tab'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Save private draft' }));
  await waitFor(() => expect(navigate).toHaveBeenCalledOnce());
  expect(request.mock.calls[1][1].body).toEqual(request.mock.calls[0][1].body);
});
