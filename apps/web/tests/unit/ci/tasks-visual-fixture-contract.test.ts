import { describe, expect, it } from 'vitest';
import {
  RECORDING_HOST_CAPTURE_ROUTE,
  routeChangedFiles,
  TASKS_CAPTURE_ROUTE,
} from '../../../../../.github/scripts/pr-visual-capture-surfaces.mjs';
import { TASKS_CAPTURE_FIXTURE_TITLE } from '../../../../../.github/scripts/pr-visual-capture-task-states.mjs';
import {
  getScreenCertTaskById,
  getScreenCertTasksFixture,
} from '../../../app/app/(shell)/dashboard/tasks/_lib/screen-cert-fixture';

const sharedFixture =
  'apps/web/app/app/(shell)/dashboard/tasks/_lib/screen-cert-fixture.ts';
const recordingHost =
  'apps/web/components/features/teleprompter-studio/TeleprompterStudioHost.tsx';

describe('Tasks rendered capture fixture contract', () => {
  it.each([
    [sharedFixture, TASKS_CAPTURE_ROUTE],
    [recordingHost, RECORDING_HOST_CAPTURE_ROUTE],
  ])(
    'can select the required row for %s from the real list and detail fixture',
    (source, route) => {
      expect(routeChangedFiles([source]).routes).toEqual([route]);

      const { tasks } = getScreenCertTasksFixture();
      const matching = tasks.filter(
        task => task.title === TASKS_CAPTURE_FIXTURE_TITLE
      );
      expect(matching).toHaveLength(1);
      const row = matching[0];
      expect(row?.assigneeKind).toBe('human');
      expect(row && getScreenCertTaskById(row.id)?.title).toBe(
        TASKS_CAPTURE_FIXTURE_TITLE
      );
    }
  );
});
