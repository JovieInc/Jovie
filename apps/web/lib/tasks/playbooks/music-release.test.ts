import { describe, expect, it } from 'vitest';
import { DEFAULT_RELEASE_TASK_TEMPLATE } from '@/lib/release-tasks/default-template';
import { buildPlaybookStepRows } from './instantiate';
import {
  MUSIC_RELEASE_PLAYBOOK,
  musicReleasePlaybookFor,
  RELEASED_MUSIC_PLAYBOOK,
} from './music-release';

const titles = (steps: readonly { title: string }[]) =>
  steps.map(step => step.title);

describe('released music plan', () => {
  it('leaves out every pitch, press, cover, date and distributor upload', () => {
    const kept = titles(RELEASED_MUSIC_PLAYBOOK.steps).join('\n');
    expect(kept).not.toMatch(/pitch|press|cover|release date|final master/i);
  });

  it('keeps credits, lyrics, Canvas, motion artwork and the smart link', () => {
    expect(titles(RELEASED_MUSIC_PLAYBOOK.steps)).toEqual(
      expect.arrayContaining([
        'Enter metadata (ISRC, UPC, credits, genres)',
        'Upload lyrics to distributor',
        'Submit lyrics to Genius',
        'Submit lyrics to Musixmatch',
        'Upload Spotify Canvas video',
        'Upload Apple Music Motion Artwork',
        'Create Jovie smart link',
      ])
    );
  });

  it('reads the mark from each template item', () => {
    expect(RELEASED_MUSIC_PLAYBOOK.steps).toHaveLength(
      DEFAULT_RELEASE_TASK_TEMPLATE.filter(item => item.usefulAfterRelease)
        .length
    );
    expect(musicReleasePlaybookFor(false)).toBe(MUSIC_RELEASE_PLAYBOOK);
    expect(musicReleasePlaybookFor(true)).toBe(RELEASED_MUSIC_PLAYBOOK);
  });

  it('gives upcoming releases the whole launch plan', () => {
    expect(titles(musicReleasePlaybookFor(false).steps)).toContain(
      'Pitch to Spotify editorial (Spotify for Artists)'
    );
  });

  it('writes no backdated due dates for released music', () => {
    const rows = buildPlaybookStepRows({
      template: RELEASED_MUSIC_PLAYBOOK,
      creatorProfileId: 'profile-1',
      targetDate: null,
      firstTaskNumber: 1,
      startPosition: 0,
      releaseId: 'release-1',
    });
    expect(rows.length).toBeGreaterThan(0);
    expect(rows.every(row => row.dueAt === null)).toBe(true);
  });
});
