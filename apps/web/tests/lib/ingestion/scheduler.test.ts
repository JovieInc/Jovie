import { afterEach, describe, expect, it, vi } from 'vitest';

const {
  mockCaptureError,
  mockMarkFailedAfterRetries,
  mockRecordErrorForRetry,
} = vi.hoisted(() => ({
  mockCaptureError: vi.fn(),
  mockMarkFailedAfterRetries: vi.fn(),
  mockRecordErrorForRetry: vi.fn(),
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: (...args: unknown[]) => mockCaptureError(...args),
}));

vi.mock('@/lib/ingestion/status-manager', () => ({
  IngestionStatusManager: {
    markFailedAfterRetries: (...args: unknown[]) =>
      mockMarkFailedAfterRetries(...args),
    recordErrorForRetry: (...args: unknown[]) =>
      mockRecordErrorForRetry(...args),
  },
}));

import {
  calculateBackoff,
  determineJobFailure,
  failJob,
  getCreatorProfileIdFromJob,
  handleIngestionJobFailure,
} from '@/lib/ingestion/scheduler';
import { ExtractionError } from '@/lib/ingestion/strategies/base';
import {
  MusicfetchBudgetExceededError,
  MusicfetchRequestError,
} from '@/lib/musicfetch/errors';

describe('ingestion scheduler helpers', () => {
  afterEach(() => {
    vi.clearAllMocks();
  });

  it('uses larger backoff profile for rate-limited failures', () => {
    vi.spyOn(Math, 'random').mockReturnValue(0.25);

    const transient = calculateBackoff(1, 'transient');
    const rateLimited = calculateBackoff(1, 'rate_limited');

    expect(rateLimited).toBeGreaterThan(transient);
  });

  it('classifies ExtractionError(RATE_LIMITED) as rate_limited', () => {
    const error = new ExtractionError('too many requests', 'RATE_LIMITED', 429);

    expect(determineJobFailure(error)).toEqual({
      message: 'too many requests',
      reason: 'rate_limited',
    });
  });

  it('classifies MusicFetch 429 errors as rate_limited', () => {
    const error = new MusicfetchRequestError(
      'MusicFetch local/global rate limit exceeded',
      429,
      60
    );

    expect(determineJobFailure(error)).toEqual({
      message: 'MusicFetch local/global rate limit exceeded',
      reason: 'rate_limited',
    });
  });

  it('classifies MusicFetch budget exhaustion as rate_limited', () => {
    const error = new MusicfetchBudgetExceededError(
      'MusicFetch daily hard budget exhausted',
      'daily',
      3600
    );

    expect(determineJobFailure(error)).toEqual({
      message: 'MusicFetch daily hard budget exhausted',
      reason: 'rate_limited',
    });
  });

  it('classifies MusicFetch 401 and 403 as permanent vendor unavailable', () => {
    for (const statusCode of [401, 403]) {
      const error = new MusicfetchRequestError(
        'MusicFetch vendor unavailable',
        statusCode
      );

      expect(determineJobFailure(error)).toEqual({
        message: 'MusicFetch vendor unavailable',
        reason: 'permanent',
      });
    }
  });

  it('classifies invalid-services MusicFetch 400 errors as permanent', () => {
    const error = new MusicfetchRequestError(
      'MusicFetch API error: 400 - services - Invalid value "soundCloud"',
      400,
      undefined,
      'services - Invalid value "soundCloud"'
    );

    expect(determineJobFailure(error)).toEqual({
      message:
        'MusicFetch API error: 400 - services - Invalid value "soundCloud"',
      reason: 'permanent',
    });
  });

  it('does not schedule retries for permanent failures', async () => {
    const where = vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue([{ id: 'job' }]),
    });
    const set = vi.fn().mockReturnValue({ where });
    const update = vi.fn().mockReturnValue({ set });
    const tx = { update } as never;

    await failJob(
      tx,
      {
        id: 'job-1',
        attempts: 1,
        maxAttempts: 3,
      } as never,
      'Invalid MusicFetch services configured',
      { reason: 'permanent' }
    );

    expect(update).toHaveBeenCalled();
    expect(set).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'failed',
        error: 'Invalid MusicFetch services configured',
      })
    );
    expect(where).toHaveBeenCalled();
  });

  it.each([1, 3])(
    'owns MusicFetch recovery retries and terminal status at attempt %i',
    async attempts => {
      const where = vi.fn().mockReturnValue({
        returning: vi.fn().mockResolvedValue([{ id: 'job' }]),
      });
      const set = vi.fn().mockReturnValue({ where });
      const tx = { update: vi.fn().mockReturnValue({ set }) } as never;
      const creatorProfileId = '7e093f2b-a8f9-4559-a9df-8f789b4432f8';
      const now = new Date('2026-10-03T00:00:00Z');
      const job: Parameters<typeof handleIngestionJobFailure>[1] = {
        id: '22222222-2222-4222-8222-222222222222',
        jobType: 'musicfetch_enrichment',
        payload: {
          creatorProfileId,
          spotifyUrl: 'https://open.spotify.com/artist/123',
          dedupKey: 'musicfetch_enrichment:123',
          recoveryClaimed: true,
        },
        status: 'processing',
        error: null,
        attempts,
        maxAttempts: 3,
        runAt: now,
        priority: 0,
        nextRunAt: null,
        dedupKey: 'musicfetch_enrichment:123',
        createdAt: now,
        updatedAt: now,
      };
      await handleIngestionJobFailure(tx, job, new Error('provider timeout'));
      if (attempts < job.maxAttempts) {
        expect(mockRecordErrorForRetry).toHaveBeenCalledWith(
          tx,
          creatorProfileId,
          'provider timeout'
        );
        expect(mockMarkFailedAfterRetries).not.toHaveBeenCalled();
        const scheduled = set.mock.calls[0]?.[0];
        expect(scheduled).toMatchObject({
          status: 'pending',
          error: 'provider timeout',
          nextRunAt: expect.any(Date),
          runAt: expect.any(Date),
        });
        expect(scheduled.nextRunAt).toBe(scheduled.runAt);
      } else {
        expect(mockRecordErrorForRetry).not.toHaveBeenCalled();
        expect(mockMarkFailedAfterRetries).toHaveBeenCalledWith(
          tx,
          creatorProfileId,
          'provider timeout'
        );
        expect(set).toHaveBeenCalledWith(
          expect.objectContaining({ status: 'failed' })
        );
      }
    }
  );

  it('marks permanent failures as failed immediately in handleIngestionJobFailure', async () => {
    const where = vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue([{ id: 'job' }]),
    });
    const set = vi.fn().mockReturnValue({ where });
    const update = vi.fn().mockReturnValue({ set });
    const tx = { update } as never;
    const error = new MusicfetchRequestError(
      'MusicFetch API error: 400 - services - Invalid value "soundCloud"',
      400,
      undefined,
      'services - Invalid value "soundCloud"'
    );

    await handleIngestionJobFailure(
      tx,
      {
        id: 'job-1',
        jobType: 'musicfetch_enrichment',
        payload: {
          creatorProfileId: '7e093f2b-a8f9-4559-a9df-8f789b4432f8',
          spotifyUrl: 'https://open.spotify.com/artist/123',
          dedupKey: 'musicfetch_enrichment:123',
        },
        attempts: 1,
        maxAttempts: 3,
      } as never,
      error
    );

    expect(mockRecordErrorForRetry).not.toHaveBeenCalled();
    expect(mockMarkFailedAfterRetries).toHaveBeenCalled();
    expect(mockCaptureError).toHaveBeenCalledWith(
      'Ingestion job permanently failed',
      error,
      expect.objectContaining({
        jobId: 'job-1',
        reason: 'permanent',
      })
    );
    expect(set).toHaveBeenCalledWith(
      expect.objectContaining({
        status: 'failed',
      })
    );
  });

  it('does not page when a MusicFetch 401 fails the job permanently', async () => {
    const where = vi.fn().mockReturnValue({
      returning: vi.fn().mockResolvedValue([{ id: 'job' }]),
    });
    const set = vi.fn().mockReturnValue({ where });
    const update = vi.fn().mockReturnValue({ set });
    const tx = { update } as never;
    const error = new MusicfetchRequestError(
      'MusicFetch vendor unavailable',
      401
    );

    await handleIngestionJobFailure(
      tx,
      {
        id: 'job-401',
        jobType: 'musicfetch_enrichment',
        payload: {
          creatorProfileId: '7e093f2b-a8f9-4559-a9df-8f789b4432f8',
          spotifyUrl: 'https://open.spotify.com/artist/123',
          dedupKey: 'musicfetch_enrichment:123',
        },
        attempts: 1,
        maxAttempts: 3,
      } as never,
      error
    );

    expect(mockRecordErrorForRetry).not.toHaveBeenCalled();
    expect(mockMarkFailedAfterRetries).toHaveBeenCalled();
    expect(mockCaptureError).not.toHaveBeenCalled();
    expect(set).toHaveBeenCalledWith(
      expect.objectContaining({ status: 'failed' })
    );
  });

  it('extracts creatorProfileId for valid ingestion payloads', () => {
    const creatorProfileId = '7e093f2b-a8f9-4559-a9df-8f789b4432f8';

    const result = getCreatorProfileIdFromJob({
      jobType: 'import_linktree',
      payload: {
        creatorProfileId,
        sourceUrl: 'https://linktr.ee/example',
        depth: 0,
      },
    } as never);

    expect(result).toBe(creatorProfileId);
  });

  it('extracts creatorProfileId for musicfetch enrichment payloads', () => {
    const creatorProfileId = '7e093f2b-a8f9-4559-a9df-8f789b4432f8';

    const result = getCreatorProfileIdFromJob({
      jobType: 'musicfetch_enrichment',
      payload: {
        creatorProfileId,
        spotifyUrl: 'https://open.spotify.com/artist/123',
        dedupKey: 'musicfetch_enrichment:123',
      },
    } as never);

    expect(result).toBe(creatorProfileId);
  });

  it('returns null for unsupported job types', () => {
    const result = getCreatorProfileIdFromJob({
      jobType: 'unsupported',
      payload: {},
    } as never);

    expect(result).toBeNull();
  });
});
