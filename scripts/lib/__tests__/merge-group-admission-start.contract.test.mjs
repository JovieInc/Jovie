import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it, vi } from 'vitest';
import { runAdmissionFromEnv } from '../merge-group-admission.mjs';

const BASE = '1'.repeat(40);
const HEAD = '2'.repeat(40);

describe('merge-group admission start stamp (JOV-17596)', () => {
  it('names a future stamp, as uutils date +%s%3N produced', async () => {
    const directory = await mkdtemp(join(tmpdir(), 'merge-admission-start-'));
    const eventPath = join(directory, 'event.json');
    await writeFile(
      eventPath,
      JSON.stringify({
        action: 'checks_requested',
        repository: { full_name: 'JovieInc/Jovie' },
        merge_group: {
          base_ref: 'refs/heads/main',
          base_sha: BASE,
          head_commit: { id: HEAD },
          head_ref: 'refs/heads/gh-readonly-queue/main/pr-123-deadbeef',
          head_sha: HEAD,
        },
      }),
      'utf8'
    );
    // uutils coreutils printed .001003148s as "100": ~99ms in the future.
    const nowMs = 1_797_637_228_050;
    const fetchImpl = vi.fn();
    try {
      await expect(
        runAdmissionFromEnv(
          {
            ADMISSION_STARTED_MS: '1797637228100',
            GH_TOKEN: 'test-token',
            GITHUB_API_URL: 'https://api.github.test',
            GITHUB_EVENT_PATH: eventPath,
            GITHUB_REPOSITORY: 'JovieInc/Jovie',
            GITHUB_SHA: HEAD,
          },
          { fetchImpl, now: () => nowMs }
        )
      ).rejects.toThrow(
        'invalid admission start: ADMISSION_STARTED_MS=1797637228100 is not a past epoch-ms value (now 1797637228050)'
      );
      expect(fetchImpl).not.toHaveBeenCalled();
    } finally {
      await rm(directory, { force: true, recursive: true });
    }
  });
});
