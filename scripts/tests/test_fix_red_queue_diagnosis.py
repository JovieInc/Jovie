"""Replay GitHub merge-group job evidence without live writes or dispatch."""
import copy
import json
from pathlib import Path
import subprocess
import sys
import tempfile
import unittest

sys.path.insert(0, str(Path(__file__).resolve().parents[1] / 'lanes'))
import fix_red_classes as classes
import fix_red_queue_diagnosis as diagnosis_machine
import lane_runner as lane

HEAD = '1dc67059ffda568706f9a69cb0462c2c65aa6544'
RUN = 44316598067
PREVIOUS_RUN = 44311146794


def feature():
    return {'number': 25955, 'headRefOid': HEAD, 'mergeStateStatus': 'CLEAN',
            'statusCheckRollup': [], 'eventKinds': ['dequeued']}


class QueueDiagnosisTest(unittest.TestCase):
    def setUp(self):
        self.log = ''
        self.status = {'sha': HEAD, 'total_count': 1, 'statuses': [
            {'context': 'jovie-queue-failure-hold/v1', 'state': 'success',
             'description': f'class=deterministic-source;n=1;run={RUN};try=1',
             'target_url': f'https://github.com/JovieInc/Jovie/actions/runs/{RUN}'}]}
        self.run = {'id': RUN, 'event': 'merge_group', 'status': 'completed', 'conclusion': 'failure',
                    'run_attempt': 1, 'head_sha': '24cdd557b4c3d14002b99bc7c4c1aee6c608bade',
                    'head_branch': 'gh-readonly-queue/main/pr-25955-8244036c4c56165d911780531743ca8fea3935ab'}

    def queue_diagnosis(self, *, annotation=True, repeat="same", extra=None):
        # GitHub failure annotations from the Storybook leaf on #25955, reduced to one viewport.
        run = {**self.run, 'workflow_id': 17, 'run_number': 2,
               'created_at': '2026-11-18T13:43:22Z'}
        prior = {**run, 'id': PREVIOUS_RUN, 'run_number': 1}
        job = {'status': 'completed', 'conclusion': 'failure', 'name': 'Storybook Surface Matrix (combined) (3)'}
        findings = [{'annotation_level': 'failure', 'message': 'Process completed with exit code 1.'}]
        if annotation:
            findings.append({
                'annotation_level': 'failure',
                'title': 'tests/e2e/storybook-overlay-collisions.spec.ts:222 — Ovie user rail keeps canonical insets (390)',
                'message': ('Error: expect(received).toBeGreaterThanOrEqual(expected)\n'
                            'Expected: >= 12\nReceived:    8'),
            })

        def read(argv):
            path = argv[-1]
            if '/workflows/' in path:
                value = {'workflow_runs': [run, prior]}
            elif '/annotations' in path:
                value = copy.deepcopy(findings)
                if '/11/' in path and repeat == 'changed':
                    value[-1]['message'] = value[-1]['message'].replace('>= 12', '>= 17')
                if '/99/' in path:
                    value = [{'annotation_level': 'failure', 'message': extra}]
            elif '/attempts/1/jobs?' in path:
                previous = f'/runs/{PREVIOUS_RUN}/' in path
                rows = [{**job, 'id': 11 if previous else 10, 'run_id': PREVIOUS_RUN if previous else RUN}]
                if extra:
                    rows.append({**rows[0], 'id': 99, 'name': 'Web Unit'})
                rows.append({**rows[0], 'id': 100, 'name': 'PR Ready'})
                rows.append({**rows[0], 'id': 101, 'name': 'Cancelled shard', 'conclusion': 'cancelled'})
                value = {'jobs': rows, 'total_count': len(rows)}
            elif path.endswith(f'/runs/{RUN}'):
                value = run
            elif argv[0] == 'run':
                return subprocess.CompletedProcess(argv, 0, self.log, '')
            else:
                self.assertEqual(path, f'repos/JovieInc/Jovie/commits/{HEAD}/status?per_page=100')
                value = self.status
            return subprocess.CompletedProcess(argv, 0, json.dumps(value), '')

        return diagnosis_machine.diagnose_queue(feature(), read, lane.REPO_SLUG, classes.classify)

    def test_repeat_assertion_survives_truncated_logs_and_fills_red_evidence(self):
        self.log = 'Process completed with exit code 1.'
        diagnosis = self.queue_diagnosis()
        self.assertEqual((diagnosis['status'], diagnosis['comparison']), ('classified', 'same'))
        self.assertEqual(len(diagnosis['jobs']), 1)
        self.assertIn('Expected: >= 12', diagnosis_machine.queue_excerpt(diagnosis))
        self.assertIn('Ovie user rail keeps canonical insets', diagnosis_machine.queue_excerpt(diagnosis))
        block = lane.pr_events.red_before_green_block({**feature(), 'queueDiagnosis': diagnosis})
        self.assertIn(f'/actions/runs/{RUN}/attempts/1', block)
        self.assertIn('Expected: >= 12', block)
        self.assertTrue(lane.pr_events.red_section_complete(block))
        self.assertEqual(lane.machine_gap.check_fingerprint({**feature(), 'queueDiagnosis': diagnosis}),
                         'fix-red-' + diagnosis['key'])
        self.assertIsNone(lane.pr_events.red_before_green_block(
            {**feature(), 'headRefOid': 'a' * 40, 'queueDiagnosis': diagnosis}))

    def test_changed_expectation_and_additional_failed_job_change_the_fingerprint(self):
        diagnosis = self.queue_diagnosis(repeat='changed')
        mixed = self.queue_diagnosis(extra='AssertionError: unexpected author')
        self.assertEqual(diagnosis['comparison'], 'changed')
        self.assertEqual(mixed['comparison'], 'same')
        self.assertNotEqual(diagnosis['key'], mixed['key'])
        self.assertEqual([job['name'] for job in mixed['jobs']],
                         ['Storybook Surface Matrix (combined) (3)', 'Web Unit'])

    def test_recovers_from_failed_step_log_and_reports_missing_or_infra(self):
        self.log = ('matrix\tstep\t2026-11-18T13:43:22.123Z '
                    '##[error]AssertionError: expected a visible label')
        self.assertEqual(self.queue_diagnosis(annotation=False)['status'], 'classified')
        self.log = 'Process completed with exit code 1.'
        unavailable = self.queue_diagnosis(annotation=False)
        self.assertEqual(unavailable['status'], 'unavailable')
        self.assertIsNone(unavailable['key'])
        self.assertEqual(self.queue_diagnosis(extra='API rate limit exceeded')['status'], 'shared-or-infra')

    def test_unavailable_queue_diagnosis_stops_before_running_a_fixer(self):
        import test_lane_runner as harness

        case = harness.FixRedTest()
        case.setUp()
        self.addCleanup(case.doCleanups)
        with tempfile.TemporaryDirectory() as tmp:
            pr = {**case.pr(checks=[]), 'eventKinds': ['dequeued'], 'queueFailure': 'legacy queue heading'}
            _, receipt, agent, again = case.run_gate(tmp, '{}', pr=pr)
        self.assertEqual(receipt['reasons'], ['queue-diagnosis:unavailable'])
        self.assertEqual(receipt['queueDiagnosis']['status'], 'unavailable')
        agent.assert_not_called()
        again.assert_not_called()
