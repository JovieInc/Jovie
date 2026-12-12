import { QueryClient } from '@tanstack/react-query';
import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type {
  WorkRef,
  WorkVersionStackView,
  WorkVersionView,
} from '@/lib/library/version-stacks';
import { workVersionsQueryKey } from '@/lib/queries/useWorkVersionsQuery';
import { expectNoA11yViolations } from '@/tests/utils/a11y';
import { LibraryAddVersion } from './LibraryAddVersion';

const { uploadPresignedLazy } = vi.hoisted(() => ({
  uploadPresignedLazy: vi.fn(),
}));

vi.mock('@/lib/blob/upload-presigned-lazy', () => ({ uploadPresignedLazy }));
vi.mock('@/hooks/useJovieAuth', () => ({
  useAuthSafe: () => ({ userId: 'user_123' }),
}));

const WORK_REF: WorkRef = {
  workType: 'release',
  workId: '7f3c2a10-4b6e-4d2a-9c1e-5a8b0d3f6e21',
};
const MIX_ID = '0b6d1c52-8e7a-4f31-a2d9-3c5e7f9a1b04';

const MIX: WorkVersionView = {
  id: MIX_ID,
  versionNumber: 2,
  role: 'mix',
  kind: 'audio',
  stemLabel: null,
  parentVersionId: null,
  origin: 'recorded',
  fileName: 'mix.wav',
  mimeType: 'audio/wav',
  sizeBytes: 1,
  durationMs: null,
  storageUrl: 'https://cdn.invalid/mix.wav',
  checksumSha256: null,
  authorUserId: null,
  createdAt: null,
  implicit: false,
  isMaster: false,
  isDefault: true,
};

const STACK: WorkVersionStackView = {
  work: WORK_REF,
  stackId: 'stack-1',
  source: 'stack',
  versions: [MIX],
  groups: [{ version: MIX, children: [] }],
  master: null,
};

function jsonResponse(body: unknown, status = 200) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'content-type': 'application/json' },
  });
}

function audioFile(name = 'Take Me Over (Mix 3).wav') {
  const file = new File([new Uint8Array([82, 73, 70, 70])], name, {
    type: 'audio/wav',
  });
  // jsdom's File has no arrayBuffer; the digest is mocked anyway.
  Object.defineProperty(file, 'arrayBuffer', {
    value: async () => new Uint8Array([82, 73, 70, 70]).buffer,
  });
  return file;
}

function setup(view: WorkVersionStackView = STACK) {
  const client = new QueryClient();
  const invalidate = vi.spyOn(client, 'invalidateQueries');
  render(
    <LibraryAddVersion workRef={WORK_REF} view={view} queryClient={client} />
  );
  return { invalidate };
}

function chooseFile(file = audioFile()) {
  fireEvent.change(screen.getByTestId('library-add-version-input'), {
    target: { files: [file] },
  });
  return file;
}

function postedBody(fetchSpy: { mock: { calls: unknown[][] } }) {
  const call = fetchSpy.mock.calls.find(
    ([url]) => url === '/api/library/versions'
  );
  return JSON.parse(String((call?.[1] as RequestInit).body));
}

/** Reports a 212.4 second length as soon as a source is set. */
class FakeAudio extends EventTarget {
  preload = '';
  duration = 212.4;
  set src(_value: string) {
    queueMicrotask(() => this.dispatchEvent(new Event('loadedmetadata')));
  }
}

beforeEach(() => {
  vi.stubGlobal('Audio', FakeAudio);
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = vi.fn(() => 'blob:audio');
      static revokeObjectURL = vi.fn();
    }
  );
  uploadPresignedLazy.mockResolvedValue({
    url: 'https://blob.invalid/jovie/audio/library/user_123/x-mix.wav',
    pathname: 'jovie/audio/library/user_123/x-mix.wav',
  });
  vi.spyOn(crypto.subtle, 'digest').mockResolvedValue(
    new Uint8Array(32).fill(171).buffer
  );
});

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  uploadPresignedLazy.mockReset();
});

describe('LibraryAddVersion', () => {
  it('uploads through the library token route, saves and refreshes versions', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        jsonResponse({ created: true, version: { versionNumber: 3 } }, 201)
      );
    const { invalidate } = setup();
    expect(screen.getByTestId('library-add-version-row')).toHaveTextContent(
      'Add Version'
    );
    chooseFile();
    expect(screen.getByTestId('library-add-version-file')).toHaveTextContent(
      'Take Me Over (Mix 3).wav'
    );
    fireEvent.change(screen.getByTestId('library-add-version-role'), {
      target: { value: 'master' },
    });
    fireEvent.click(screen.getByTestId('library-add-version-save'));

    expect(
      await screen.findByTestId('library-add-version-notice')
    ).toHaveTextContent('Saved as v3');
    expect(screen.getByTestId('library-add-version-row')).toBeInTheDocument();
    expect(invalidate).toHaveBeenCalledWith({
      queryKey: workVersionsQueryKey(WORK_REF),
    });
    const [pathname, , options] = uploadPresignedLazy.mock.calls[0] ?? [];
    expect(pathname).toMatch(/^jovie\/audio\/library\/user_123\//);
    expect(options).toMatchObject({
      handleUploadUrl: '/api/library/audio/upload-token',
      contentType: 'audio/wav',
    });
    expect(postedBody(fetchSpy)).toMatchObject({
      workType: 'release',
      workId: WORK_REF.workId,
      role: 'master',
      origin: 'recorded',
      checksumSha256: 'ab'.repeat(32),
      durationMs: 212_400,
      stemLabel: null,
      parentVersionId: null,
      blobPathname: 'jovie/audio/library/user_123/x-mix.wav',
      fileName: 'Take Me Over (Mix 3).wav',
      fileMimeType: 'audio/wav',
    });
  });

  it('says Already Saved for an identical file', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ created: false, version: { versionNumber: 2 } })
    );
    const { invalidate } = setup();
    chooseFile();
    fireEvent.click(screen.getByTestId('library-add-version-save'));
    const notice = await screen.findByTestId('library-add-version-notice');
    expect(notice).toHaveTextContent('Already Saved as v2');
    expect(notice).toHaveAttribute('data-tone', 'quiet');
    expect(invalidate).toHaveBeenCalled();
  });

  it('keeps the form and shows a quiet message when the server refuses', async () => {
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      jsonResponse({ code: 'storage_key_in_use' }, 409)
    );
    const { invalidate } = setup();
    chooseFile();
    fireEvent.click(screen.getByTestId('library-add-version-save'));
    const notice = await screen.findByTestId('library-add-version-notice');
    expect(notice).toHaveTextContent(
      'This Upload Is Already Saved as a Version'
    );
    expect(notice).toHaveAttribute('data-tone', 'error');
    expect(screen.getByTestId('library-add-version-form')).toBeInTheDocument();
    expect(invalidate).not.toHaveBeenCalled();
  });

  it('shows an inline message instead of throwing when the upload fails', async () => {
    const fetchSpy = vi.spyOn(globalThis, 'fetch');
    uploadPresignedLazy.mockRejectedValue(new Error('network down'));
    setup();
    chooseFile();
    fireEvent.click(screen.getByTestId('library-add-version-save'));
    expect(
      await screen.findByTestId('library-add-version-notice')
    ).toHaveTextContent('Version Was Not Saved');
    expect(fetchSpy).not.toHaveBeenCalled();
  });

  it('requires a stem name and defaults its parent to the newest mix', async () => {
    const fetchSpy = vi
      .spyOn(globalThis, 'fetch')
      .mockResolvedValue(
        jsonResponse({ created: true, version: { versionNumber: 3 } }, 201)
      );
    setup();
    chooseFile(audioFile('drums.wav'));
    fireEvent.change(screen.getByTestId('library-add-version-role'), {
      target: { value: 'stem' },
    });
    expect(screen.getByTestId('library-add-version-parent')).toHaveValue(
      MIX_ID
    );
    fireEvent.click(screen.getByTestId('library-add-version-save'));
    expect(screen.getByTestId('library-add-version-notice')).toHaveTextContent(
      'Name This Stem'
    );
    expect(uploadPresignedLazy).not.toHaveBeenCalled();

    fireEvent.change(screen.getByTestId('library-add-version-stem-label'), {
      target: { value: 'Drums' },
    });
    fireEvent.click(screen.getByTestId('library-add-version-save'));
    await waitFor(() =>
      expect(
        screen.getByTestId('library-add-version-notice')
      ).toHaveTextContent('Saved as v3')
    );
    expect(postedBody(fetchSpy)).toMatchObject({
      role: 'stem',
      stemLabel: 'Drums',
      parentVersionId: MIX_ID,
    });
  });

  it('turns off Stem when the work has no version to hang it on', () => {
    setup({ ...STACK, source: 'empty', versions: [], groups: [] });
    chooseFile();
    const stem = screen.getByRole('option', { name: 'Stem' });
    expect(stem).toBeDisabled();
  });

  it('rejects a file that is not audio before uploading', async () => {
    setup();
    chooseFile(new File(['x'], 'notes.txt', { type: 'text/plain' }));
    fireEvent.click(screen.getByTestId('library-add-version-save'));
    expect(
      await screen.findByTestId('library-add-version-notice')
    ).toHaveAttribute('data-tone', 'error');
    expect(uploadPresignedLazy).not.toHaveBeenCalled();
  });

  it('paints drag-active feedback on the folder and clears it on cancel', () => {
    setup();
    const folder = screen.getByTestId('library-add-version');
    const row = screen.getByTestId('library-add-version-row');
    const dataTransfer = {
      files: [audioFile('pending.wav')],
      types: ['Files'],
    };

    expect(folder).toHaveAttribute('data-drop-active', 'false');
    fireEvent.dragOver(row, { dataTransfer });
    expect(folder).toHaveAttribute('data-drop-active', 'true');
    expect(folder.className).toContain('bg-surface-1');

    fireEvent.dragLeave(row, { dataTransfer });
    expect(folder).toHaveAttribute('data-drop-active', 'false');
    expect(folder.className).not.toContain('bg-surface-1');
    expect(screen.getByTestId('library-add-version-row')).toBeInTheDocument();
  });

  it('activates the file picker from the keyboard', async () => {
    setup();
    const input = document.querySelector(
      "input[type='file']"
    ) as HTMLInputElement;
    const click = vi.spyOn(input, 'click').mockImplementation(() => {});
    const row = screen.getByTestId('library-add-version-row');

    row.focus();
    expect(row).toHaveFocus();
    await userEvent.keyboard('{Enter}');
    expect(click).toHaveBeenCalled();
  });

  it('takes a dropped file without the Files panel seeing the drop', () => {
    setup();
    const row = screen.getByTestId('library-add-version-row');
    const file = audioFile('dropped.wav');
    const dataTransfer = { files: [file], types: ['Files'] };
    const dropped = fireEvent.drop(row, { dataTransfer });
    expect(dropped).toBe(false);
    expect(screen.getByTestId('library-add-version-file')).toHaveTextContent(
      'dropped.wav'
    );
  });
});

describe('LibraryAddVersion certificate', () => {
  it('keeps the row and the stem form axe-clean', async () => {
    const { container } = render(
      <LibraryAddVersion
        workRef={WORK_REF}
        view={STACK}
        queryClient={new QueryClient()}
      />
    );
    await expectNoA11yViolations(container);

    chooseFile(audioFile('drums.wav'));
    fireEvent.change(screen.getByTestId('library-add-version-role'), {
      target: { value: 'stem' },
    });
    await expectNoA11yViolations(container);
  });

  it('keeps the typed stem name and focus across a re-render and Escape', async () => {
    const user = userEvent.setup();
    const client = new QueryClient();
    const props = { workRef: WORK_REF, view: STACK, queryClient: client };
    const { rerender } = render(<LibraryAddVersion {...props} />);
    chooseFile(audioFile('drums.wav'));
    fireEvent.change(screen.getByTestId('library-add-version-role'), {
      target: { value: 'stem' },
    });

    const stem = screen.getByTestId('library-add-version-stem-label');
    await user.click(stem);
    await user.type(stem, 'Drums');
    expect(stem).toHaveValue('Drums');
    expect(stem).toHaveFocus();

    rerender(<LibraryAddVersion {...props} />);
    expect(stem).toHaveValue('Drums');
    expect(stem).toHaveFocus();
    await user.keyboard('{Escape}');
    expect(stem).toHaveValue('Drums');
  });
});
