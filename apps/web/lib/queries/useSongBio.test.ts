import { renderHook } from '@testing-library/react';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const { useReleasesQuery } = vi.hoisted(() => ({ useReleasesQuery: vi.fn() }));
vi.mock('./useReleasesQuery', () => ({ useReleasesQuery }));

import { useSongBio } from './useSongBio';

const release = (title: string, status = 'released') => ({
  title,
  status,
  releaseType: 'album',
  releaseDate: '2024-01-01',
  artistNames: ['Low Harbour'],
});
const profile = { displayName: 'Low Harbour', bio: null };

describe('useSongBio', () => {
  beforeEach(() => {
    useReleasesQuery.mockReturnValue({
      data: [release('A'), release('B'), release('Draft', 'draft')],
    });
  });

  it('builds the page’s sentence from released songs only', () => {
    const { result } = renderHook(() =>
      useSongBio({ id: 'p1' }, profile, 'about')
    );
    expect(result.current).toBe('Low Harbour’s records include B and A.');
    expect(useReleasesQuery).toHaveBeenCalledWith('p1', { enabled: true });
  });

  it.each([
    ['a written bio', { ...profile, bio: 'Mine.' }, 'about'],
    ['an emptied bio', { ...profile, bio: '' }, 'about'],
    ['no profile yet', null, 'about'],
  ])('stays out with %s', (_label, value, tab) => {
    const { result } = renderHook(() => useSongBio({ id: 'p1' }, value, tab));
    expect(result.current).toBeNull();
    expect(useReleasesQuery).toHaveBeenLastCalledWith('p1', { enabled: false });
  });

  it('loads nothing until the About tab is open', () => {
    renderHook(() => useSongBio(undefined, profile, 'social'));
    expect(useReleasesQuery).toHaveBeenLastCalledWith('', { enabled: false });
  });
});
