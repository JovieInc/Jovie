import { describe, expect, it } from 'vitest';
import {
  attestedJob,
  authorize,
  binaryAttestation,
  gh,
  job,
  NEWER,
  OLDER,
  RELEASE,
  testflightRun,
  validMarker,
} from './fixtures/ios-testflight-activation';

describe.skipIf(!gh)(
  'iOS TestFlight source/transport receipts (real gh)',
  () => {
    it('recovers the certified source when beta succeeded but the first marker publisher failed', async () => {
      const result = await authorize({
        legacyRuns: [testflightRun(80, NEWER)],
        testflightJobs: { '80/attempts/1': [attestedJob(NEWER)] },
        binaries: [
          {
            id: 500,
            runId: 80,
            attempt: 1,
            payload: binaryAttestation(OLDER, NEWER),
          },
        ],
      });
      expect(result.code, result.stderr).toBe(0);
      expect(result.outputs.baseline_sha).toBe(OLDER);
    });

    it('rejects malformed beta step metadata instead of guessing a legacy source', async () => {
      const beta = {
        ...job('Upload Internal TestFlight', NEWER),
        steps: undefined,
      };
      const result = await authorize({
        legacyRuns: [testflightRun(80, NEWER)],
        testflightJobs: { '80/attempts/1': [beta] },
      });
      expect(result.code).toBe(1);
      expect(result.stdout).toContain('step provenance is unknown');
    });

    it('reads the uploaded source from a v2 marker while authenticating the transport job', async () => {
      const binary = binaryAttestation(OLDER, NEWER, 70);
      const marker = {
        ...validMarker(OLDER, 70),
        schema: 'jovie-testflight-upload/v2',
        transportSha: NEWER,
        ...{
          lease: binary.lease,
          binarySha256: binary.binarySha256,
          buildNumber: binary.buildNumber,
        },
      };
      const result = await authorize({
        testflightMarkers: [{ id: 7, runId: 70, marker }],
        testflightRuns: { 70: testflightRun(70, NEWER) },
        testflightJobs: {
          '70/attempts/1': [
            job('Upload Internal TestFlight', NEWER, 'success', 9),
          ],
        },
      });
      expect(result.code, result.stderr).toBe(0);
      expect(result.outputs.baseline_sha).toBe(OLDER);
      const mismatch = await authorize({
        testflightMarkers: [
          {
            id: 7,
            runId: 70,
            marker: {
              ...marker,
              lease: { ...binary.lease, sourceSha: RELEASE },
            },
          },
        ],
      });
      expect(mismatch.code).toBe(1);
      expect(mismatch.stdout).toContain(
        'contradicts its source/transport attestation'
      );
    });

    it('a late older marker cannot regress the greatest proven upload source', async () => {
      const result = await authorize({
        testflightMarkers: [
          { id: 8, runId: 70, marker: validMarker(OLDER, 70) },
          { id: 7, runId: 71, marker: validMarker(RELEASE, 71) },
        ],
        testflightRuns: {
          70: testflightRun(70, OLDER),
          71: testflightRun(71, RELEASE),
        },
        testflightJobs: {
          '70/attempts/1': [
            job('Upload Internal TestFlight', OLDER, 'success', 9),
          ],
          '71/attempts/1': [
            job('Upload Internal TestFlight', RELEASE, 'success', 9),
          ],
        },
      });
      expect(result.code, result.stderr).toBe(0);
      expect(result.outputs.already_released).toBe('true');
    });
  }
);
