#!/usr/bin/env tsx
import { readFileSync } from 'node:fs';
import { runAtomicDbOperation } from '@/lib/db/legacy-transaction';
import {
  GoldenPathFixtureTargetError,
  prepareGoldenPathCatalogFixture,
} from '../tests/helpers/golden-path-catalog-fixture';

async function main() {
  const connectionFile = process.env.GOLDEN_PATH_NEON_CONNECTION_FILE;
  if (!connectionFile)
    throw new GoldenPathFixtureTargetError(
      'Missing ephemeral branch connection receipt'
    );
  const connection: unknown = JSON.parse(readFileSync(connectionFile, 'utf8'));
  if (
    !connection ||
    typeof connection !== 'object' ||
    Array.isArray(connection)
  ) {
    throw new GoldenPathFixtureTargetError(
      'Invalid ephemeral branch connection receipt'
    );
  }
  const report = await prepareGoldenPathCatalogFixture(
    {
      atomic: operation =>
        runAtomicDbOperation(operation, {
          actorId: 'golden-path-fixture-reset',
          system: true,
          retry: 'never',
        }),
    },
    process.env,
    connection as Record<string, unknown>
  );
  console.log(JSON.stringify(report));
}

void main().then(
  () => process.exit(0),
  error => {
    // Database errors and connection receipts may contain credentials.
    console.error(
      error instanceof GoldenPathFixtureTargetError
        ? error.message
        : 'Golden Path inherited catalog fixture reset failed; no journey ran.'
    );
    process.exit(1);
  }
);
