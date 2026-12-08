import { render, screen } from '@testing-library/react';
import type { ComponentPropsWithoutRef } from 'react';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import ReleaseFacesPage from './page';

const { loadAppShellRouteContext, loadReleaseFaceReview } = vi.hoisted(() => ({
  loadAppShellRouteContext: vi.fn(),
  loadReleaseFaceReview: vi.fn(),
}));

vi.mock('@/app/app/(shell)/app-shell-route-context', () => ({
  loadAppShellRouteContext,
}));
vi.mock('@/lib/releases/face-review.server', () => ({
  loadReleaseFaceReview,
  saveReleaseFaceReview: vi.fn(),
}));
vi.mock('@/components/shell/ArtworkThumb', () => ({
  ArtworkThumb: () => null,
}));
vi.mock('next/link', () => ({
  default: (props: ComponentPropsWithoutRef<'a'>) => <a {...props} />,
}));
vi.mock('next/navigation', () => ({
  notFound: () => {
    throw new Error('Not found');
  },
}));

const releaseId = '3adeb875-8e6e-46f0-9b6a-0804d6c93ecc';
const artwork = {
  title: 'Release',
  artworkUrl: 'https://example.com/cover.jpg',
  artworkKey: 'current-artwork',
};
const pageProps = { params: Promise.resolve({ releaseId }) };

beforeEach(() => {
  vi.resetAllMocks();
  loadAppShellRouteContext.mockResolvedValue({
    ok: true,
    profileId: 'profile',
  });
});

describe('release face approvals page', () => {
  it('renders both approval states for the active profile and release', async () => {
    loadReleaseFaceReview.mockResolvedValue({
      ...artwork,
      faces: [
        { number: 1, status: 'approved' },
        { number: 2, status: 'unapproved' },
      ],
    });
    render(await ReleaseFacesPage(pageProps));

    expect(loadReleaseFaceReview).toHaveBeenCalledWith('profile', releaseId);
    expect(
      screen.getByRole('heading', { name: 'Face Approvals' })
    ).toBeVisible();
    expect(screen.getAllByRole('listitem')[0]).toHaveTextContent(
      'Face 1Approved'
    );
    expect(screen.getAllByRole('listitem')[1]).toHaveTextContent(
      'Face 2Unapproved'
    );
    expect(
      screen.getByRole('button', { name: 'Save face status' })
    ).toBeEnabled();
  });

  it('shows the empty review for an artwork with no saved faces', async () => {
    loadReleaseFaceReview.mockResolvedValue({ ...artwork, faces: [] });
    render(await ReleaseFacesPage(pageProps));

    expect(screen.getByText('No faces recorded.')).toBeVisible();
  });

  it('requires artwork before accepting reviews', async () => {
    loadReleaseFaceReview.mockResolvedValue({
      title: 'Release',
      artworkUrl: null,
      artworkKey: null,
      faces: [],
    });
    render(await ReleaseFacesPage(pageProps));

    expect(screen.getByText(/Add artwork to this release/)).toBeVisible();
    expect(
      screen.queryByRole('button', { name: 'Save face status' })
    ).toBeNull();
  });

  it('rejects a release outside the active profile', async () => {
    loadReleaseFaceReview.mockResolvedValue(null);

    await expect(ReleaseFacesPage(pageProps)).rejects.toThrow('Not found');
  });
});
