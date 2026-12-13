import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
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
  REPO,
  readOutputs,
  readQuotaReset,
  repoRoot,
  routes,
  runWithRealGh,
  tempRoot,
  testflightRun,
  validMarker,
  World,
  workflow,
} from './fixtures/ios-testflight-activation';

describe.skipIf(!gh)(
  'iOS TestFlight marker receipts after authorization (real gh)',
  () => {
    async function record(
      binary: ReturnType<typeof binaryAttestation>,
      betaSha = NEWER,
      {
        publisherAttempt = 1,
        source = RELEASE,
        quota,
        env = {},
      }: {
        publisherAttempt?: number;
        source?: string;
        quota?: World['quota'];
        env?: Record<string, string>;
      } = {}
    ) {
      const root = tempRoot('jovie-testflight-record-');
      const output = join(root, 'output');
      writeFileSync(output, '');
      const step = workflow.jobs['record-upload'].steps?.find(
        step => step.id === 'record'
      );
      const result = await runWithRealGh({
        script: String(step?.run),
        env: {
          REPOSITORY: REPO,
          RELEASE_SHA: source,
          TRANSPORT_SHA: NEWER,
          RUN_ID: '90',
          RUN_ATTEMPT: String(publisherAttempt),
          LEASE: JSON.stringify(binaryAttestation(source, NEWER, 90).lease),
          ...env,
          GITHUB_WORKSPACE: repoRoot,
          GITHUB_OUTPUT: output,
          GH_API_HOLD_BUDGET_SECONDS: String(
            step?.env?.GH_API_HOLD_BUDGET_SECONDS
          ),
          RUNNER_TEMP: root,
        },
        route: routes({
          testflightRuns: { 90: testflightRun(90, NEWER, publisherAttempt) },
          testflightJobs: {
            '90/attempts/1': [
              job('Upload Internal TestFlight', betaSha, 'success', 9),
            ],
            ...(publisherAttempt > 1
              ? { [`90/attempts/${publisherAttempt}`]: [] }
              : {}),
          },
          binaries: [{ id: 500, runId: 90, attempt: 1, payload: binary }],
          ...(quota ? { quota } : {}),
        }),
      });
      return {
        ...result,
        path: join(root, 'testflight-upload-verified.json'),
        outputs: readOutputs(output),
      };
    }

    it('consumes a publisher-only rerun receipt from its failed earlier upload attempt', async () => {
      const published = await record(
        binaryAttestation(OLDER, NEWER, 90),
        NEWER,
        {
          publisherAttempt: 2,
          source: OLDER,
        }
      );
      expect(published.code, published.stderr).toBe(0);
      const marker = JSON.parse(readFileSync(published.path, 'utf8'));
      expect(marker.uploadRunAttempt).toBe('1');
      const recovered = await authorize({
        mainSha: NEWER,
        testflightMarkers: [{ id: 7, runId: 90, marker }],
        testflightRuns: { 90: testflightRun(90, NEWER, 2) },
        testflightAttempts: {
          '90/attempts/1': {
            ...testflightRun(90, NEWER),
            conclusion: 'failure',
          },
        },
        testflightJobs: { '90/attempts/1': [attestedJob(NEWER)] },
      });
      expect(recovered.code, recovered.stderr).toBe(0);
      expect(recovered.outputs.baseline_sha).toBe(OLDER);
    });

    it.each([
      ['same-attempt contradiction', 'failure', 1, true, 'success'],
      ['cancelled prior attempt', 'cancelled', 2, true, 'success'],
      ['timed-out prior attempt', 'timed_out', 2, true, 'success'],
      ['unknown prior conclusion', null, 2, true, 'success'],
      ['invalid latest attempt', 'failure', 0, true, 'success'],
      ['legacy failed attempt', 'failure', 2, false, 'success'],
      ['failed beta', 'failure', 2, true, 'failure'],
    ] as const)(
      'rejects publisher recovery with %s',
      async (_name, conclusion, latestAttempt, attested, betaConclusion) => {
        const binary = binaryAttestation(OLDER, NEWER, 90);
        const marker = {
          ...validMarker(OLDER, 90),
          ...(attested
            ? {
                schema: 'jovie-testflight-upload/v2',
                transportSha: NEWER,
                lease: binary.lease,
                binarySha256: binary.binarySha256,
                buildNumber: binary.buildNumber,
              }
            : {}),
        };
        const transport = attested ? NEWER : OLDER;
        const result = await authorize({
          mainSha: NEWER,
          testflightMarkers: [{ id: 7, runId: 90, marker }],
          testflightRuns: { 90: testflightRun(90, transport, latestAttempt) },
          testflightAttempts: {
            '90/attempts/1': { ...testflightRun(90, transport), conclusion },
          },
          testflightJobs: {
            '90/attempts/1': [
              job('Upload Internal TestFlight', transport, betaConclusion, 9),
            ],
          },
        });
        expect(result.code).toBe(1);
        expect(result.stdout).toContain(
          'none fully proves a successful upload'
        );
      }
    );
    it('records independent source and transport with the exact binary digest', async () => {
      const result = await record(binaryAttestation(RELEASE, NEWER, 90));
      expect(result.code, result.stderr).toBe(0);
      expect(JSON.parse(readFileSync(result.path, 'utf8'))).toMatchObject({
        schema: 'jovie-testflight-upload/v2',
        sha: RELEASE,
        transportSha: NEWER,
        binarySha256: 'd'.repeat(64),
        buildNumber: '44',
        uploadJob: '9',
        lease: { sourceSha: RELEASE, transportSha: NEWER },
      });
    });
    it('refuses a source/job transport mismatch or a binary from another source', async () => {
      const wrongJob = await record(
        binaryAttestation(RELEASE, NEWER, 90),
        RELEASE
      );
      expect(wrongJob.code).toBe(1);
      expect(existsSync(wrongJob.path)).toBe(false);
      const wrongBinary = await record(binaryAttestation(OLDER, NEWER, 90));
      expect(wrongBinary.code).toBe(1);
      expect(existsSync(wrongBinary.path)).toBe(false);
    });

    it('defers an installation 403 whose reset is outside the 180s record budget without writing a marker', async () => {
      const summary = join(
        tempRoot('jovie-testflight-record-summary-'),
        'summary'
      );
      writeFileSync(summary, '');
      const deferred = await record(
        binaryAttestation(RELEASE, NEWER, 90),
        NEWER,
        {
          quota: {
            path: 'actions/runs/90',
            message: 'API rate limit exceeded for installation',
            resetInSeconds: 10_000,
          },
          env: { GITHUB_STEP_SUMMARY: summary },
        }
      );
      const { epoch: resetEpoch, iso: resetIso } = readQuotaReset(
        deferred.stderr
      );
      expect(deferred.code, deferred.stderr).toBe(0);
      expect(deferred.outputs.quota_deferred).toBe('true');
      expect(deferred.outputs.quota_reset_epoch).toBe(resetEpoch);
      expect(deferred.stderr).toContain('outside the 180s budget');
      expect(deferred.stdout).toContain(
        `Installation quota resets at ${resetIso}. Deferring the TestFlight upload record for ${RELEASE}. No marker was written; the same upload is recorded after the reset.`
      );
      expect(readFileSync(summary, 'utf8')).toContain('No marker was written');
      expect(existsSync(deferred.path)).toBe(false);
    });

    it('fails a second outside-budget defer instead of skipping the marker', async () => {
      const retried = await record(
        binaryAttestation(RELEASE, NEWER, 90),
        NEWER,
        {
          quota: {
            path: 'actions/runs/90',
            message: 'API rate limit exceeded for installation',
            resetInSeconds: 10_000,
          },
          env: { TESTFLIGHT_RECORD_QUOTA_RETRY: '1' },
        }
      );
      expect(retried.code, retried.stderr).toBe(1);
      expect(retried.stderr).toContain(
        'TestFlight upload record deferred again after the quota retry. Not passing.'
      );
      expect(retried.outputs.quota_deferred).toBeUndefined();
      expect(existsSync(retried.path)).toBe(false);
    });

    it('records the marker when the installation quota resets inside the 180s budget', async () => {
      const recorded = await record(
        binaryAttestation(RELEASE, NEWER, 90),
        NEWER,
        {
          quota: {
            path: 'actions/runs/90',
            message: 'API rate limit exceeded for installation',
            resetInSeconds: -30,
            failures: 1,
          },
        }
      );
      expect(recorded.code, recorded.stderr).toBe(0);
      expect(recorded.outputs.quota_deferred).toBeUndefined();
      expect(JSON.parse(readFileSync(recorded.path, 'utf8'))).toMatchObject({
        schema: 'jovie-testflight-upload/v2',
        sha: RELEASE,
        transportSha: NEWER,
        binarySha256: 'd'.repeat(64),
        buildNumber: '44',
        uploadJob: '9',
      });
      expect(recorded.stderr).toContain('Holding 0s');
    });

    it('stays fatal for a permission 403 and a rate limit with no reset', async () => {
      const denied = await record(
        binaryAttestation(RELEASE, NEWER, 90),
        NEWER,
        {
          quota: {
            path: 'actions/runs/90',
            message: 'Resource not accessible by integration',
          },
        }
      );
      expect(denied.code, denied.stderr).toBe(1);
      expect(denied.outputs.quota_deferred).toBeUndefined();
      expect(denied.stdout).not.toContain('No marker was written');
      expect(existsSync(denied.path)).toBe(false);

      const missingReset = await record(
        binaryAttestation(RELEASE, NEWER, 90),
        NEWER,
        {
          quota: {
            path: 'actions/runs/90',
            message: 'API rate limit exceeded for installation',
            resetInSeconds: null,
          },
        }
      );
      expect(missingReset.code, missingReset.stderr).toBe(1);
      expect(missingReset.stderr).toContain('no x-ratelimit-reset');
      expect(missingReset.outputs.quota_deferred).toBeUndefined();
      expect(existsSync(missingReset.path)).toBe(false);
    });
  }
);
