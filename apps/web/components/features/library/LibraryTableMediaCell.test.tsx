import { fireEvent, render, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { buildLibraryReleaseAssets } from '@/app/app/(shell)/library/library-data';
import {
  LibraryPreviewContext,
  LibraryTableMediaCell,
} from './LibraryTableMediaCell';

const [asset] = buildLibraryReleaseAssets([
  {
    profileId: 'profile-1',
    id: 'release-1',
    title: 'Preview fixture',
    artistNames: ['Artist'],
    status: 'released',
    artworkUrl: null,
    slug: 'preview-fixture',
    smartLinkPath: '/artist/preview-fixture',
    providers: [],
    releaseType: 'single',
    isExplicit: false,
    totalTracks: 1,
    previewUrl: 'https://example.invalid/audio-preview.mp3',
    previewVerification: 'verified',
  },
]);

describe('LibraryTableMediaCell', () => {
  it('dispatches the authorized preview without triggering its row handlers', () => {
    const onTogglePreview = vi.fn();
    const onRowClick = vi.fn();
    const onRowKeyDown = vi.fn();
    render(
      <LibraryPreviewContext.Provider
        value={{ playingPreviewId: null, onTogglePreview }}
      >
        <table>
          <tbody>
            <tr onClick={onRowClick} onKeyDown={onRowKeyDown}>
              <td>
                <LibraryTableMediaCell asset={asset!} className='h-6 w-6' />
              </td>
            </tr>
          </tbody>
        </table>
      </LibraryPreviewContext.Provider>
    );
    const play = screen.getByRole('button', {
      name: 'Play Preview for Preview fixture',
    });
    fireEvent.keyDown(play, { key: ' ' });
    fireEvent.click(play);
    expect(onRowKeyDown).not.toHaveBeenCalled();
    expect(onRowClick).not.toHaveBeenCalled();
    expect(onTogglePreview).toHaveBeenCalledOnce();
  });

  it('never exposes play for an unverified preview URL', () => {
    const onTogglePreview = vi.fn();
    render(
      <LibraryPreviewContext.Provider
        value={{ playingPreviewId: null, onTogglePreview }}
      >
        <LibraryTableMediaCell
          asset={{ ...asset!, previewVerification: 'missing' }}
          className='h-6 w-6'
        />
      </LibraryPreviewContext.Provider>
    );
    expect(screen.getByText('No audio preview')).toBeInTheDocument();
    expect(screen.queryByRole('button')).not.toBeInTheDocument();
    expect(onTogglePreview).not.toHaveBeenCalled();
  });
});
