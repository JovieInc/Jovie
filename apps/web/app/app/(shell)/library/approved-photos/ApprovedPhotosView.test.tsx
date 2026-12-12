import { fireEvent, render, screen, waitFor } from '@testing-library/react';
import { beforeEach, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  auth: vi.fn(),
  owner: vi.fn(),
  list: vi.fn(),
  revoke: vi.fn(),
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('Not found');
  },
}));
vi.mock('@/lib/auth/cached', () => ({ getCachedAuth: mocks.auth }));
vi.mock('@/lib/mobile/photos/approved-read', () => ({
  activePhotoOwner: mocks.owner,
}));
vi.mock('@/lib/mobile/photos/store', () => ({
  listApprovedPhotos: mocks.list,
  revokeApprovedPhoto: mocks.revoke,
}));
vi.mock('@/lib/mobile/photos/media-link', () => ({
  signedPhotoLink: (_: string, versionId: string) => ({
    url: `/media/${versionId}?proof=test`,
  }),
}));
vi.mock('next/cache', () => ({ revalidatePath: vi.fn() }));

import { ApprovedPhotosView } from './ApprovedPhotosView';

const owner = { userId: 'user', profileId: 'profile' };
const photo = {
  assetId: '85cab5c5-0def-4256-91ef-8999c9a53f43',
  versionId: 'edit',
  originalVersionId: 'original',
  capturedAt: '2026-12-05T09:00:00Z',
};

beforeEach(() => {
  vi.clearAllMocks();
  mocks.auth.mockResolvedValue({ userId: owner.userId });
  mocks.owner.mockResolvedValue(owner);
  mocks.list.mockResolvedValue({
    photos: [photo],
    addedToday: 1,
    nextCursor: null,
  });
});

const load = () => ApprovedPhotosView({});

it('shows the approved edit, toggles to its original and confirms revoke', async () => {
  render(await load());
  expect(mocks.list).toHaveBeenCalledWith(owner, undefined);
  expect(screen.getByText('1 added today')).toBeInTheDocument();
  expect(screen.getByRole('img', { name: /edited photo/i })).toHaveAttribute(
    'src',
    '/media/edit?proof=test'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Original' }));
  expect(screen.getByRole('img', { name: /original photo/i })).toHaveAttribute(
    'src',
    '/media/original?proof=test'
  );
  fireEvent.click(screen.getByRole('button', { name: 'Revoke' }));
  expect(mocks.revoke).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole('button', { name: 'Confirm Revoke' }));
  await waitFor(() =>
    expect(mocks.revoke).toHaveBeenCalledWith(owner, photo.assetId)
  );

  mocks.list.mockResolvedValue({ photos: [], addedToday: 0, nextCursor: null });
  const refreshed = await load();
  // A refresh after the approval row is archived renders an empty pool.
  const { container } = render(refreshed);
  expect(container.querySelector('img')).toBeNull();
  expect(screen.getByText('No approved photos.')).toBeInTheDocument();
});

it('does not load photos without an authenticated owner', async () => {
  mocks.auth.mockResolvedValue({ userId: null });
  await expect(load()).rejects.toThrow();
  expect(mocks.list).not.toHaveBeenCalled();
});
