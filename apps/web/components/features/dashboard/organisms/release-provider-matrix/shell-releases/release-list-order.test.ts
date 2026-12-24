import { describe, expect, it } from 'vitest';
import type { ReleaseViewModel } from '@/lib/discography/types';
import { orderReleasesForList } from './release-list-order';

const NOW = Date.parse('2026-12-23T12:00:00Z');

function rel(
  id: string,
  releaseDate: string | undefined,
  status: ReleaseViewModel['status'] = 'released'
): ReleaseViewModel {
  return { id, releaseDate, status } as ReleaseViewModel;
}

const ids = (list: readonly ReleaseViewModel[]) => list.map(r => r.id);

describe('orderReleasesForList (JOV-17987)', () => {
  it('puts what comes out next on top, soonest first, then newest first', () => {
    const ordered = orderReleasesForList(
      [
        rel('old', '2019-05-01'),
        rel('far', '2027-06-01', 'scheduled'),
        rel('recent', '2026-11-01'),
        rel('next', '2027-01-10', 'scheduled'),
      ],
      NOW
    );
    expect(ids(ordered)).toEqual(['next', 'far', 'recent', 'old']);
  });

  it('treats a future-dated release as upcoming whatever its status', () => {
    const ordered = orderReleasesForList(
      [rel('out', '2026-12-01'), rel('future-draft', '2027-02-01', 'draft')],
      NOW
    );
    expect(ids(ordered)).toEqual(['future-draft', 'out']);
  });

  it('keeps undated drafts above the catalog and undated releases last', () => {
    const ordered = orderReleasesForList(
      [
        rel('undated-out', undefined),
        rel('out', '2025-01-01'),
        rel('undated-draft', undefined, 'draft'),
        rel('undated-scheduled', undefined, 'scheduled'),
        rel('soon', '2027-01-01', 'scheduled'),
      ],
      NOW
    );
    expect(ids(ordered)).toEqual([
      'soon',
      'undated-scheduled',
      'undated-draft',
      'out',
      'undated-out',
    ]);
  });

  it('is stable for equal dates and leaves the input untouched', () => {
    const input = [rel('a', '2024-01-01'), rel('b', '2024-01-01')];
    expect(ids(orderReleasesForList(input, NOW))).toEqual(['a', 'b']);
    expect(ids(input)).toEqual(['a', 'b']);
  });

  it('handles an empty list', () => {
    expect(orderReleasesForList([], NOW)).toEqual([]);
  });
});
