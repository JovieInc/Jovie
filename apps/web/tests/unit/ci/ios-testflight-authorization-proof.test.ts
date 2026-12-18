import { describe, expect, it } from 'vitest';
import {
  authorize,
  gh,
  job,
  NEWER,
  OLDER,
  RELEASE,
  REPO,
  testflightRun,
  validMarker,
  World,
} from './fixtures/ios-testflight-activation';

describe.skipIf(!gh)(
  'iOS TestFlight authorization proof gates (real gh)',
  () => {
    it('requires exactly one successful Production Verified job for the SHA', async () => {
      for (const controllerJobs of [
        [],
        [job('Production Verified', RELEASE, 'failure')],
        [job('Production Verified', NEWER)],
        [
          job('Production Verified', RELEASE),
          job('Production Verified', RELEASE, 'success', 2),
        ],
      ]) {
        const result = await authorize({ controllerJobs });
        expect(result.code, JSON.stringify(controllerJobs)).toBe(1);
        expect(result.outputs.authorized).toBe('false');
        expect(result.stdout + result.stderr).toContain(
          'lacks exact successful Production Verified evidence'
        );
      }
    });

    it('stands down when the controller skipped Production Verified', async () => {
      // A successful controller run may legitimately skip verification, e.g.
      // when the fleet gate held deployment. That is not missing evidence and
      // must not fail main; the generation simply has nothing to release.
      const result = await authorize({
        controllerJobs: [job('Production Verified', RELEASE, 'skipped')],
      });
      expect(result.code, result.stderr).toBe(0);
      expect(result.outputs.authorized).toBe('false');
      expect(result.stdout + result.stderr).toContain(
        'yielded the release lease'
      );
    });

    it('still fails when Production Verified is absent entirely', async () => {
      const result = await authorize({ controllerJobs: [] });
      expect(result.code).toBe(1);
      expect(result.outputs.authorized).toBe('false');
    });

    it('lets a manual dispatch rebuild only verified current main', async () => {
      const manual = {
        EVENT_NAME: 'workflow_dispatch',
        MANUAL_SHA: RELEASE,
        TRIGGER_RUN_ID: '',
        TRIGGER_RUN_ATTEMPT: '',
      };
      const unproven = await authorize({}, manual);
      expect(unproven.code).toBe(1);
      expect(unproven.outputs.authorized).toBe('false');
      expect(
        unproven.requests.some(request =>
          request.includes('production-generation-verified-')
        )
      ).toBe(true);
    });

    it('uses the newest fully proven upload marker as the baseline', async () => {
      const result = await authorize({
        testflightMarkers: [
          { id: 7, runId: 70, marker: validMarker(OLDER, 70) },
        ],
        testflightRuns: { 70: testflightRun(70, OLDER) },
        testflightJobs: {
          '70/attempts/1': [
            job('Upload Internal TestFlight', OLDER, 'success', 9),
          ],
        },
      });
      expect(result.code, result.stderr).toBe(0);
      expect(result.outputs).toMatchObject({
        authorized: 'true',
        baseline_sha: OLDER,
      });
    });

    it('marks an exact generation that already reached TestFlight', async () => {
      const result = await authorize({
        testflightMarkers: [
          { id: 7, runId: 70, marker: validMarker(RELEASE, 70) },
        ],
        testflightRuns: { 70: testflightRun(70, RELEASE) },
        testflightJobs: {
          '70/attempts/1': [
            job('Upload Internal TestFlight', RELEASE, 'success', 9),
          ],
        },
      });
      expect(result.code, result.stderr).toBe(0);
      expect(result.outputs.already_released).toBe('true');
    });

    it('fails closed when markers exist but none proves an upload', async () => {
      for (const world of [
        // Malformed marker JSON.
        { testflightMarkers: [{ id: 7, runId: 70, marker: '{not json' }] },
        // Marker run identity does not match its artifact's run.
        {
          testflightMarkers: [
            { id: 7, runId: 70, marker: validMarker(OLDER, 71) },
          ],
        },
        // Marked upload job did not succeed.
        {
          testflightMarkers: [
            { id: 7, runId: 70, marker: validMarker(OLDER, 70) },
          ],
          testflightRuns: { 70: testflightRun(70, OLDER) },
          testflightJobs: {
            '70/attempts/1': [
              job('Upload Internal TestFlight', OLDER, 'failure', 9),
            ],
          },
        },
      ] satisfies World[]) {
        const result = await authorize(world);
        expect(result.code, JSON.stringify(world)).toBe(1);
        expect(result.stdout + result.stderr).toContain(
          'none fully proves a successful upload'
        );
        // Unprovable stable history must not fall back to legacy run scanning.
        expect(
          result.requests.some(request => request.includes('/runs?branch=main'))
        ).toBe(false);
      }
    });

    it('bootstraps a legacy baseline only from an exact successful upload job', async () => {
      const legacy = await authorize({
        legacyRuns: [
          { ...testflightRun(81, NEWER), event: 'workflow_dispatch' },
          testflightRun(80, OLDER, 2),
        ],
        testflightJobs: {
          // Newest run only authorized; its upload job was skipped.
          '81/attempts/1': [
            job('Upload Internal TestFlight', NEWER, 'skipped'),
          ],
          '80/attempts/1': [
            job('Upload Internal TestFlight', OLDER, 'failure'),
          ],
          '80/attempts/2': [job('Upload Internal TestFlight', OLDER)],
        },
      });
      expect(legacy.code, legacy.stderr).toBe(0);
      expect(legacy.outputs.baseline_sha).toBe(OLDER);
      expect(legacy.requests).toContain(
        `GET repos/${REPO}/actions/runs/80/attempts/2/jobs?per_page=100`
      );
    });
  }
);
