import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { expect, it, vi } from 'vitest';
import { ReleaseDraftCopies, ReleaseDraftProvider } from './ReleaseDraftCopies';

const copy = vi.hoisted(() => vi.fn());
vi.mock('@/hooks/useClipboard', () => ({ useClipboard: () => ({ copy }) }));

it('copies only the selected song’s draft without offering to send it', async () => {
  const user = userEvent.setup();
  const song = {
    platform: 'Instagram',
    body: 'Indigo Kites live at dusk.',
    reason: 'Copy this draft to post it yourself.',
  };
  render(
    <ReleaseDraftProvider
      drafts={{ song: [song], other: [{ ...song, body: 'Another song' }] }}
    >
      <ReleaseDraftCopies releaseId='song' />
    </ReleaseDraftProvider>
  );
  expect(screen.queryByText('Another song')).toBeNull();
  expect(screen.getAllByRole('button')).toHaveLength(1);
  await user.click(
    screen.getByRole('button', { name: 'Copy Instagram draft' })
  );
  expect(copy).toHaveBeenCalledWith(song.body);
});
