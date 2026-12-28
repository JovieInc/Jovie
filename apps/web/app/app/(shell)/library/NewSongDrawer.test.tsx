import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, expect, it, vi } from 'vitest';
import { NewSongDrawer } from './NewSongDrawer';

const { create, publish } = vi.hoisted(() => ({
  create: vi.fn(),
  publish: vi.fn(),
}));
vi.mock('../dashboard/releases/actions', () => ({ createRelease: create }));
vi.mock('./publish-song', () => ({ publishSong: publish }));
vi.mock('next/navigation', () => ({ useRouter: () => ({ refresh: vi.fn() }) }));
vi.mock('@/components/molecules/DatePicker', () => ({
  DatePicker: ({
    id,
    onChange,
  }: {
    id: string;
    onChange: (day: string) => void;
  }) => (
    <button type='button' id={id} onClick={() => onChange('2099-01-09')}>
      Choose
    </button>
  ),
}));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.clearAllMocks();
});

it('keeps incomplete songs private and waits for the upload before publishing the same draft', async () => {
  vi.stubGlobal(
    'URL',
    class extends URL {
      static createObjectURL = () => 'blob:cover';
      static revokeObjectURL = vi.fn();
    }
  );
  const upload = vi
    .fn()
    .mockResolvedValueOnce({ ok: false })
    .mockResolvedValueOnce({ ok: true });
  vi.stubGlobal('fetch', upload);
  create.mockResolvedValue({
    success: true,
    release: { id: 'song', profileId: 'artist' },
  });
  publish.mockResolvedValue('/artist/half-light');
  render(<NewSongDrawer onClose={vi.fn()} />);
  const submit = screen.getByRole('button', { name: 'Make Link' });
  fireEvent.change(screen.getByLabelText('Song Name'), {
    target: { value: 'Half Light' },
  });
  fireEvent.click(submit);
  expect(screen.getByRole('alert')).toHaveTextContent('Add a cover.');
  fireEvent.change(screen.getByLabelText('Cover'), {
    target: { files: [new File(['art'], 'art.png', { type: 'image/png' })] },
  });
  fireEvent.click(submit);
  expect(screen.getByRole('alert')).toHaveTextContent(
    'Choose a future release date.'
  );
  expect(create).not.toHaveBeenCalled();
  expect(screen.getByAltText('Selected cover')).toHaveAttribute(
    'src',
    'blob:cover'
  );
  fireEvent.click(screen.getByLabelText('Comes Out'));
  fireEvent.click(submit);
  await waitFor(() =>
    expect(screen.getByRole('alert')).toHaveTextContent('cover didn’t upload')
  );
  expect(publish).not.toHaveBeenCalled();
  fireEvent.click(submit);
  expect(
    await screen.findByRole('link', { name: 'Half Light' })
  ).toHaveAttribute('href', '/artist/half-light');
  expect(create).toHaveBeenCalledTimes(1);
  expect(create).toHaveBeenCalledWith({
    title: 'Half Light',
    releaseType: 'single',
  });
  expect(publish).toHaveBeenCalledWith({
    id: 'song',
    profileId: 'artist',
    date: '2099-01-09',
    zone: Intl.DateTimeFormat().resolvedOptions().timeZone,
  });
});
