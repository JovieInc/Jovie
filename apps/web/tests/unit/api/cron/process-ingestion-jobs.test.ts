import { NextResponse } from 'next/server';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const {
  mockCaptureError,
  mockClaimPendingJobs,
  mockHandleIngestionJobFailure,
  mockLoggerError,
  mockProcessJob,
  mockRequeueFailedSpotifyImports,
  mockRequeueHeldClaimReach,
  mockSucceedJob,
  mockVerifyCronRequest,
  mockWithRetry,
  mockWithSystemIngestionSession,
} = vi.hoisted(() => ({
  mockCaptureError: vi.fn(),
  mockWithRetry: vi.fn(),
  mockClaimPendingJobs: vi.fn(),
  mockHandleIngestionJobFailure: vi.fn(),
  mockLoggerError: vi.fn(),
  mockProcessJob: vi.fn(),
  mockRequeueFailedSpotifyImports: vi.fn(),
  mockRequeueHeldClaimReach: vi.fn(),
  mockSucceedJob: vi.fn(),
  mockVerifyCronRequest: vi.fn(),
  mockWithSystemIngestionSession: vi.fn(),
}));

vi.mock('@/lib/cron/auth', () => ({
  verifyCronRequest: mockVerifyCronRequest,
}));

vi.mock('@/lib/db', () => ({
  withRetry: mockWithRetry,
}));

vi.mock('@/lib/error-tracking', () => ({
  captureError: mockCaptureError,
}));

vi.mock('@/lib/ingestion/processor', () => ({
  SELF_MANAGED_JOB_TYPES: new Set([
    'import_beacons',
    'import_laylo',
    'import_tiktok',
    'import_twitter',
    'import_youtube',
  ]),
  claimPendingJobs: mockClaimPendingJobs,
  handleIngestionJobFailure: mockHandleIngestionJobFailure,
  processJob: mockProcessJob,
  succeedJob: mockSucceedJob,
}));

vi.mock('@/lib/claim/reach-recheck.server', () => ({
  requeueHeldClaimReach: mockRequeueHeldClaimReach,
}));
vi.mock('@/lib/onboarding/spotify-import-retry', () => ({
  requeueFailedSpotifyImports: mockRequeueFailedSpotifyImports,
}));

vi.mock('@/lib/ingestion/session', () => ({
  withSystemIngestionSession: mockWithSystemIngestionSession,
}));

vi.mock('@/lib/utils/logger', () => ({
  logger: {
    error: mockLoggerError,
  },
}));

describe('GET /api/cron/process-ingestion-jobs', () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.resetModules();
    mockVerifyCronRequest.mockReturnValue(null);
    mockWithRetry.mockImplementation(
      async (operation: () => Promise<unknown>) => operation()
    );
    mockWithSystemIngestionSession.mockImplementation(async callback =>
      callback({})
    );
    mockClaimPendingJobs.mockResolvedValue([
      { id: 'job_1', jobType: 'musicfetch', attempts: 0 },
    ]);
    mockProcessJob.mockResolvedValue(undefined);
    mockSucceedJob.mockResolvedValue(undefined);
    mockHandleIngestionJobFailure.mockResolvedValue(undefined);
    mockRequeueFailedSpotifyImports.mockResolvedValue(0);
    mockRequeueHeldClaimReach.mockResolvedValue(0);
  });

  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it('returns the cron auth failure response directly', async () => {
    mockVerifyCronRequest.mockReturnValueOnce(
      NextResponse.json({ error: 'Unauthorized' }, { status: 401 })
    );

    const { GET } = await import('@/app/api/cron/process-ingestion-jobs/route');
    const response = await GET(
      new Request('http://localhost/api/cron/process-ingestion-jobs')
    );

    expect(response.status).toBe(401);
    await expect(response.json()).resolves.toEqual({ error: 'Unauthorized' });
  });

  it('re-queues failed onboarding Spotify imports and held claims before claiming jobs', async () => {
    const { GET } = await import('@/app/api/cron/process-ingestion-jobs/route');
    await GET(new Request('http://localhost/api/cron/process-ingestion-jobs'));

    for (const sweep of [
      mockRequeueFailedSpotifyImports,
      mockRequeueHeldClaimReach,
    ]) {
      expect(sweep).toHaveBeenCalledWith(expect.any(Date));
      expect(sweep.mock.invocationCallOrder[0]).toBeLessThan(
        mockClaimPendingJobs.mock.invocationCallOrder[0]
      );
    }
  });

  it('claims pending jobs through withRetry for transient failures', async () => {
    const { GET } = await import('@/app/api/cron/process-ingestion-jobs/route');
    await GET(new Request('http://localhost/api/cron/process-ingestion-jobs'));

    expect(mockWithRetry).toHaveBeenCalledWith(
      expect.any(Function),
      'ingestion.claimPendingJobs'
    );
    expect(mockClaimPendingJobs).toHaveBeenCalled();
  });

  it('processes claimed jobs and returns an empty errors array on success', async () => {
    const { GET } = await import('@/app/api/cron/process-ingestion-jobs/route');
    const response = await GET(
      new Request('http://localhost/api/cron/process-ingestion-jobs')
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      ok: true,
      attempted: 1,
      processed: 1,
      errors: [],
    });
  });

  it('includes failed job messages in the returned errors array', async () => {
    mockClaimPendingJobs.mockResolvedValueOnce([
      { id: 'job_1', jobType: 'musicfetch', attempts: 0 },
      { id: 'job_2', jobType: 'spotify', attempts: 1 },
    ]);
    mockProcessJob
      .mockResolvedValueOnce(undefined)
      .mockRejectedValueOnce(new Error('timed out'));

    const { GET } = await import('@/app/api/cron/process-ingestion-jobs/route');
    const response = await GET(
      new Request('http://localhost/api/cron/process-ingestion-jobs')
    );
    const payload = await response.json();

    expect(response.status).toBe(200);
    expect(payload).toEqual({
      ok: true,
      attempted: 2,
      processed: 1,
      errors: ['Job job_2: timed out'],
    });
    expect(mockHandleIngestionJobFailure).toHaveBeenCalledWith(
      {},
      expect.objectContaining({ id: 'job_2' }),
      expect.any(Error)
    );
    expect(mockCaptureError).toHaveBeenCalledWith(
      'Ingestion job failed',
      expect.any(Error),
      expect.objectContaining({
        route: '/api/cron/process-ingestion-jobs',
        jobId: 'job_2',
        jobType: 'spotify',
        attempts: 1,
      })
    );
  });

  it('returns 500 when claiming jobs crashes at the top level', async () => {
    const crash = new Error('claim crashed');
    mockWithSystemIngestionSession.mockRejectedValueOnce(crash);

    const { GET } = await import('@/app/api/cron/process-ingestion-jobs/route');
    const response = await GET(
      new Request('http://localhost/api/cron/process-ingestion-jobs')
    );

    expect(response.status).toBe(500);
    await expect(response.json()).resolves.toEqual({
      error: 'Failed to process ingestion jobs',
    });
    expect(mockCaptureError).toHaveBeenCalledWith(
      'Ingestion cron processing failed',
      crash,
      expect.objectContaining({
        route: '/api/cron/process-ingestion-jobs',
        method: 'GET',
      })
    );
    expect(mockLoggerError).toHaveBeenCalled();
  });
});
