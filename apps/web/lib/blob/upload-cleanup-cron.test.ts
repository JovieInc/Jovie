import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => ({ sizes: vi.fn(), takes: vi.fn() }));

vi.mock('./stored-size-check', () => ({ runStoredSizeChecks: h.sizes }));
vi.mock('@/lib/teleprompter/takes/upload-intents', () => ({
  cleanupExpiredTeleprompterUploadIntents: h.takes,
}));

import { uploadCleanupCronJobs } from './upload-cleanup-cron';

const runSubJob = async (_name: string, job: () => Promise<unknown>) => {
  try {
    return { data: await job() };
  } catch (error) {
    return { error: (error as Error).message };
  }
};

describe('upload cleanup on the frequent job', () => {
  const lines: string[] = [];

  beforeEach(() => {
    lines.length = 0;
    vi.spyOn(process.stdout, 'write').mockImplementation(chunk => {
      lines.push(String(chunk));
      return true;
    });
    h.sizes.mockResolvedValue({ checked: 2, removed: 1 });
    h.takes.mockResolvedValue({ scanned: 3, deleted: 3, failed: 0 });
  });
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('runs both cleanups and logs their counts', async () => {
    await expect(uploadCleanupCronJobs(runSubJob)).resolves.toEqual({
      storedSizeChecks: { data: { checked: 2, removed: 1 } },
      teleprompterUploadIntents: {
        data: { scanned: 3, deleted: 3, failed: 0 },
      },
    });
    expect(h.takes).toHaveBeenCalledWith({ limit: 50 });
    expect(lines).toEqual([
      'upload-cleanup: storedSizeChecks {"checked":2,"removed":1}\n',
      'upload-cleanup: teleprompterUploadIntents {"scanned":3,"deleted":3,"failed":0}\n',
    ]);
  });

  it('still cleans up takes when the size checks fail', async () => {
    h.sizes.mockRejectedValue(new Error('down'));
    const results = await uploadCleanupCronJobs(runSubJob);
    expect(results.storedSizeChecks).toEqual({ error: 'down' });
    expect(results.teleprompterUploadIntents).toHaveProperty('data');
    expect(lines[0]).toBe('upload-cleanup: storedSizeChecks "failed"\n');
  });

  it('fails the take job, with its counts logged, when a cleanup failed', async () => {
    h.takes.mockResolvedValue({ scanned: 2, deleted: 1, failed: 1 });
    const results = await uploadCleanupCronJobs(runSubJob);
    expect(results.teleprompterUploadIntents).toEqual({
      error: '1 take upload cleanups failed',
    });
    expect(lines[1]).toContain('"failed":1');
  });
});
