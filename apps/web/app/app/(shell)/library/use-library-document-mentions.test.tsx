// @vitest-environment jsdom

import { act, render, renderHook, screen } from '@testing-library/react';
import { describe, expect, it, vi } from 'vitest';
import { useLibraryDocumentMentions } from './use-library-document-mentions';

const useReleasesQuery = vi.hoisted(() =>
  vi.fn(() => ({
    data: [
      {
        id: 'night-drive',
        title: 'Night Drive',
        providers: [{ key: 'spotify' }],
      },
    ],
  }))
);
vi.mock('@/lib/queries/useReleasesQuery', () => ({ useReleasesQuery }));
vi.mock('@/components/organisms/release-sidebar/ReleaseSidebar', () => ({
  ReleaseSidebar: ({ release }: { release: { title: string } }) => (
    <aside aria-label='Release Details'>{release.title}</aside>
  ),
}));

describe('Library document mentions', () => {
  it('opens the DSP panel and its release in the existing release drawer', () => {
    const { result } = renderHook(() =>
      useLibraryDocumentMentions('creator', 'Campaign')
    );
    expect(useReleasesQuery).toHaveBeenCalledWith('creator');
    const spotify = result.current.mentions.entities.find(
      entity => entity.id === 'spotify'
    );
    expect(spotify).toBeDefined();
    if (!spotify) throw new Error('Spotify is missing from the DSP registry');

    act(() => result.current.mentions.onOpen(spotify));
    const { rerender } = render(result.current.panel);
    const connectedRelease = screen.getByRole('button', {
      name: 'Night Drive',
    });
    act(() => connectedRelease.click());
    rerender(result.current.panel);
    expect(
      screen.getByRole('complementary', { name: 'Release Details' })
    ).toHaveTextContent('Night Drive');
  });
});
