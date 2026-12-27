import { describe, expect, it } from 'vitest';
import {
  parseExportDate,
  parseThematicCsv,
  parseYouTubeVideoUrl,
  ThematicCsvError,
} from './thematic-csv';

const HEADER =
  'Song Title,Artist,ISRC,Platform,Video URL,Video Title,Channel Name,Channel URL,Published Date,Views,Status';

function csv(...rows: string[]) {
  return [HEADER, ...rows].join('\n');
}

describe('parseYouTubeVideoUrl', () => {
  it.each([
    ['https://www.youtube.com/watch?v=AAAAAAAAAA1&t=3', 'AAAAAAAAAA1'],
    ['https://youtu.be/AAAAAAAAAA2?si=x', 'AAAAAAAAAA2'],
    ['https://m.youtube.com/shorts/AAAAAAAAAA3', 'AAAAAAAAAA3'],
    ['http://youtube.com/embed/AAAAAAAAAA4', 'AAAAAAAAAA4'],
  ])('reads %s', (url, id) => {
    expect(parseYouTubeVideoUrl(url)).toEqual({ videoId: id });
  });

  it.each([
    ['javascript:alert(1)', 'unsafe_url'],
    ['https://viewer@www.youtube.com/watch?v=AAAAAAAAAA1', 'unsafe_url'],
    ['https://www.youtube.com:8443/watch?v=AAAAAAAAAA1', 'unsafe_url'],
    ['not a url', 'unsafe_url'],
    [
      'https://youtube.com.evil.test/watch?v=AAAAAAAAAA1',
      'unsupported_platform',
    ],
    ['https://www.tiktok.com/@x/video/1', 'unsupported_platform'],
    ['https://www.youtube.com/watch?v=short', 'invalid_video_id'],
    ['https://www.youtube.com/@channel', 'invalid_video_id'],
  ])('rejects %s', (url, reason) => {
    expect(parseYouTubeVideoUrl(url)).toEqual({ reason });
  });
});

describe('parseExportDate', () => {
  it('accepts ISO and US dates and rejects nonsense', () => {
    expect(parseExportDate('2024-03-04')).toBe('2024-03-04T00:00:00.000Z');
    expect(parseExportDate('3/4/2024')).toBe('2024-03-04T00:00:00.000Z');
    expect(parseExportDate('yesterday')).toBeNull();
    expect(parseExportDate('1999-01-01')).toBeNull();
  });
});

describe('parseThematicCsv', () => {
  it('normalizes rows and rebuilds canonical video URLs', () => {
    const result = parseThematicCsv(
      csv(
        'May Fit,Synthetic Artist,us-s1z-24-00001,YouTube,https://youtu.be/AAAAAAAAAA1?si=track,Morning Vlog,Creator One,https://www.youtube.com/channel/UCaaaaaaaaaaaaaaaaaaaaaa,3/1/2024,"12,345",',
        'May Fit,Synthetic Artist,,YouTube,https://www.youtube.com/watch?v=AAAAAAAAAA2,Gone,Creator Two,,2024-02-01,99,Video unavailable'
      )
    );
    expect(result.totalRowCount).toBe(2);
    expect(result.rejected).toEqual([]);
    expect(result.rows[0]).toMatchObject({
      songKey: 'isrc:USS1Z2400001',
      isrc: 'USS1Z2400001',
      videoId: 'AAAAAAAAAA1',
      videoUrl: 'https://www.youtube.com/watch?v=AAAAAAAAAA1',
      channelId: 'UCaaaaaaaaaaaaaaaaaaaaaa',
      channelName: 'Creator One',
      publishedAt: '2024-03-01T00:00:00.000Z',
      viewCount: 12345,
      availability: 'available',
    });
    expect(result.rows[1]).toMatchObject({
      songKey: 'title:may fit|synthetic artist',
      availability: 'unavailable',
      viewCount: 99,
    });
  });

  it('rejects unsafe, foreign and incomplete rows with a reason', () => {
    const result = parseThematicCsv(
      csv(
        'May Fit,A,,YouTube,javascript:alert(1),,,,,,',
        'May Fit,A,,TikTok,https://www.tiktok.com/@x/video/1,,,,,,',
        ',A,,YouTube,https://youtu.be/AAAAAAAAAA1,,,,,,',
        'May Fit,A,,YouTube,,,,,,,'
      )
    );
    expect(result.rows).toEqual([]);
    expect(result.rejected).toEqual([
      { line: 2, reason: 'unsafe_url' },
      { line: 3, reason: 'unsupported_platform' },
      { line: 4, reason: 'missing_song' },
      { line: 5, reason: 'missing_video' },
    ]);
  });

  it('collapses duplicate song-video rows but keeps distinct songs on one video', () => {
    const result = parseThematicCsv(
      csv(
        'May Fit,A,,YouTube,https://youtu.be/AAAAAAAAAA1,,,,,10,',
        'May Fit,A,,YouTube,https://www.youtube.com/watch?v=AAAAAAAAAA1,,,,,20,',
        'June Run,A,,YouTube,https://youtu.be/AAAAAAAAAA1,,,,,20,'
      )
    );
    expect(result.duplicateRowCount).toBe(1);
    expect(result.rows).toHaveLength(2);
    expect(new Set(result.rows.map(row => row.videoId)).size).toBe(1);
  });

  it('refuses files without the columns it needs', () => {
    expect(() => parseThematicCsv('Artist,Views\nA,1')).toThrow(
      ThematicCsvError
    );
    expect(() => parseThematicCsv('Song,Views\nA,1')).toThrow(
      'No video URL or video ID column found'
    );
  });
});
