// @vitest-environment node
import { neon } from '@neondatabase/serverless';
import { afterEach, expect, it, vi } from 'vitest';
import { backfillUnambiguousWorkClaims } from './backfill-unambiguous-work-claims';

vi.mock('@neondatabase/serverless', () => ({ neon: vi.fn() }));

afterEach(() => vi.restoreAllMocks());

it('requires an explicit database and validates the profile scope before connecting', async () => {
  await expect(backfillUnambiguousWorkClaims([], undefined)).rejects.toThrow(
    'Set WORK_CLAIMS_DATABASE_URL'
  );
  await expect(
    backfillUnambiguousWorkClaims(['--profile-id', 'invalid'], undefined)
  ).rejects.toThrow('--profile-id must be a UUID');
  expect(neon).not.toHaveBeenCalled();
});

it('defaults to a read-only report and enables writes only with --apply', async () => {
  const query = vi.fn().mockResolvedValue([{ claims_to_insert: 1 }]);
  vi.mocked(neon).mockReturnValue({ query } as unknown as ReturnType<
    typeof neon
  >);
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  const databaseUrl = 'postgresql://example.test/work-claims';
  const profileId = '00000000-0000-0000-0000-000000000001';

  await backfillUnambiguousWorkClaims(['--profile-id', profileId], databaseUrl);
  expect(query.mock.calls[0][0]).not.toContain('INSERT INTO');
  expect(query.mock.calls[0][1]).toEqual([profileId, profileId]);
  expect(JSON.parse(log.mock.calls[0][0])).toEqual({
    apply: false,
    profileId,
    claims_to_insert: 1,
  });

  await backfillUnambiguousWorkClaims(['--apply'], databaseUrl);
  expect(query.mock.calls[1][0]).toContain('INSERT INTO work_identity_claims');
});

it('prints help without connecting', async () => {
  const log = vi.spyOn(console, 'log').mockImplementation(() => {});
  await backfillUnambiguousWorkClaims(['--help'], undefined);
  expect(log).toHaveBeenCalledWith(
    expect.stringContaining('Defaults to dry run')
  );
});
