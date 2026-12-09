import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import {
  GoldenPathFixtureTargetError,
  prepareGoldenPathCatalogFixture,
} from '../tests/helpers/golden-path-catalog-fixture';

vi.mock('@/lib/db/legacy-transaction', () => ({
  runAtomicDbOperation: vi.fn(),
}));
vi.mock(
  '../tests/helpers/golden-path-catalog-fixture',
  async importOriginal => ({
    ...(await importOriginal<
      typeof import('../tests/helpers/golden-path-catalog-fixture')
    >()),
    prepareGoldenPathCatalogFixture: vi.fn(),
  })
);

describe('Golden Path catalog fixture command', () => {
  let directory: string;
  let connectionFile: string;
  const connection = { branch_id: 'br-owned-fixture' };
  const report = {
    branchId: 'br-owned-fixture',
    branchName: 'golden-path-47746880811-1',
    fixtureProfiles: 1,
    archivedReleases: 1,
    releasedIdentityClaims: 2,
    removedAccessGrants: 1,
  };

  beforeEach(() => {
    vi.resetModules();
    directory = mkdtempSync(join(tmpdir(), 'golden-path-fixture-command-'));
    connectionFile = join(directory, 'connection.json');
    writeFileSync(connectionFile, JSON.stringify(connection));
    vi.stubEnv('GOLDEN_PATH_NEON_CONNECTION_FILE', connectionFile);
    vi.mocked(prepareGoldenPathCatalogFixture)
      .mockReset()
      .mockResolvedValue(report);
    vi.mocked(runAtomicDbOperation).mockReset();
    vi.spyOn(process, 'exit').mockImplementation(() => undefined as never);
    vi.spyOn(console, 'log').mockImplementation(() => {});
    vi.spyOn(console, 'error').mockImplementation(() => {});
  });

  afterEach(() => {
    rmSync(directory, { recursive: true, force: true });
    vi.restoreAllMocks();
    vi.unstubAllEnvs();
  });

  async function run() {
    await import('./prepare-golden-path-catalog-fixture');
    await vi.waitFor(() => expect(process.exit).toHaveBeenCalled());
  }

  it('runs the guarded reset in one non-retrying system transaction and reports success', async () => {
    const operation = vi.fn();
    vi.mocked(prepareGoldenPathCatalogFixture).mockImplementation(async db => {
      await db.atomic(operation);
      return report;
    });
    await run();
    expect(prepareGoldenPathCatalogFixture).toHaveBeenCalledExactlyOnceWith(
      expect.objectContaining({ atomic: expect.any(Function) }),
      process.env,
      connection
    );
    expect(runAtomicDbOperation).toHaveBeenCalledExactlyOnceWith(operation, {
      actorId: 'golden-path-fixture-reset',
      system: true,
      retry: 'never',
    });
    expect(console.log).toHaveBeenCalledExactlyOnceWith(JSON.stringify(report));
    expect(console.error).not.toHaveBeenCalled();
    expect(process.exit).toHaveBeenCalledExactlyOnceWith(0);
  });

  it.each([undefined, 'null', '[]', '"not a receipt"', '{invalid json'])(
    'refuses a missing or malformed receipt before a reset: %s',
    async contents => {
      if (contents === undefined) {
        vi.stubEnv('GOLDEN_PATH_NEON_CONNECTION_FILE', undefined);
      } else {
        writeFileSync(connectionFile, contents);
      }
      await run();
      expect(prepareGoldenPathCatalogFixture).not.toHaveBeenCalled();
      expect(runAtomicDbOperation).not.toHaveBeenCalled();
      expect(console.log).not.toHaveBeenCalled();
      expect(console.error).toHaveBeenCalledOnce();
      expect(process.exit).toHaveBeenCalledExactlyOnceWith(1);
    }
  );

  it.each([
    {
      error: new GoldenPathFixtureTargetError('Wrong ephemeral branch'),
      message: 'Wrong ephemeral branch',
    },
    {
      error: new Error('private database connection diagnostic'),
      message:
        'Golden Path inherited catalog fixture reset failed; no journey ran.',
    },
  ])(
    'reports a failed reset without disclosing private errors: $message',
    async ({ error, message }) => {
      vi.mocked(prepareGoldenPathCatalogFixture).mockRejectedValue(error);
      await run();
      expect(console.log).not.toHaveBeenCalled();
      expect(console.error).toHaveBeenCalledExactlyOnceWith(message);
      expect(process.exit).toHaveBeenCalledExactlyOnceWith(1);
    }
  );
});
