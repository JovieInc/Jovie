import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { ghShape } from '../../../packages/api-client/gh.ts';
import {
  ArtifactReadError,
  artifactZipArgs,
  createStageArtifactReader,
  extractArtifactEntry,
} from '../stage-artifact-reader.mjs';

describe('stage artifact reader', () => {
  it('classifies REST artifact ZIP GET as core read (not graphql write)', () => {
    const args = artifactZipArgs('JovieInc/Jovie', 12345);
    expect(args).toEqual([
      'api',
      'repos/JovieInc/Jovie/actions/artifacts/12345/zip',
    ]);
    expect(ghShape(args)).toMatchObject({
      resource: 'core',
      write: false,
      idempotent: true,
    });
  });

  it('extracts the exact archive entry and rejects wrong paths', () => {
    const dir = mkdtempSync(join(tmpdir(), 'zip-entry-'));
    const archivePath = join(dir, 'artifact.zip');
    const payload = '{"schema":"jovie-stage-event/v1"}\n';
    writeFileSync(join(dir, 'stage-events.ndjson'), payload);
    execFileSync('zip', ['-q', archivePath, 'stage-events.ndjson'], {
      cwd: dir,
    });
    const zipBytes = readFileSync(archivePath);
    const text = extractArtifactEntry(zipBytes, 'stage-events.ndjson', {
      exec: execFileSync,
    });
    expect(text).toBe(payload);
    expect(() =>
      extractArtifactEntry(zipBytes, 'missing.ndjson', { exec: execFileSync })
    ).toThrow(ArtifactReadError);
    rmSync(dir, { recursive: true, force: true });
  });

  it('binds artifact id to run id through the default reader', async () => {
    const payload = '{"schema":"jovie-stage-event/v1"}\n';
    const dir = mkdtempSync(join(tmpdir(), 'reader-'));
    const archivePath = join(dir, 'artifact.zip');
    writeFileSync(join(dir, 'stage-events.ndjson'), payload);
    execFileSync('zip', ['-q', archivePath, 'stage-events.ndjson'], {
      cwd: dir,
    });
    const zipBytes = readFileSync(archivePath);
    rmSync(dir, { recursive: true, force: true });

    const reader = createStageArtifactReader({
      fetchArchiveBytes: async () => zipBytes,
      exec: execFileSync,
    });
    const result = await reader({
      id: 99,
      repository: 'JovieInc/Jovie',
      run: 4242,
      runAttempt: 1,
      name: 'automation-liveness-receipts',
      file: 'stage-events.ndjson',
    });
    expect(result.text).toBe(payload);
    expect(result.provenance).toMatchObject({
      artifactId: 99,
      runId: 4242,
      runAttempt: 1,
    });
  });
});
