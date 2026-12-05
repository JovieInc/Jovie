import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it, vi } from 'vitest';
import {
  controllerRun,
  earlyCoalescedJobs,
  job,
  repo,
  run,
  sha,
  workflowId,
} from './production-marker-test-fixtures';

const testDir = dirname(fileURLToPath(import.meta.url));

export function registerProducerActivationEvidenceTests(
  processRunner: ReturnType<typeof vi.fn>
) {
  describe('producer activation evidence CLI', () => {
    const producerCreatedAt = '2026-09-10T02:16:03Z';
    const coalescedJobs = [
      job(
        'Production Release / Check current main before release',
        1,
        'completed',
        'success'
      ),
      job(
        'Production Release / Promote to Production',
        1,
        'completed',
        'skipped'
      ),
      job('Production Verified', 1, 'completed', 'success'),
      job(
        'Production Release / Centralized production rollback',
        1,
        'completed',
        'skipped'
      ),
    ];

    async function runCliWithProducerEvidence(
      supersede: boolean,
      producerJobs = coalescedJobs,
      successorSha = 'b'.repeat(40),
      producerHead = sha,
      comparison: object | null = null,
      successorComparison = { status: 'ahead', behind_by: 0 }
    ) {
      const calls: string[] = [];
      processRunner.mockImplementation((command: string, args: string[]) => {
        const endpoint = args[1];
        calls.push(`${command} ${args.join(' ')}`);
        let output: string;
        if (command === 'gh' && args[0] === 'api') {
          if (endpoint.includes('/artifacts?')) {
            output = JSON.stringify({ total_count: 0, artifacts: [] });
          } else if (
            endpoint ===
            `repos/${repo}/actions/runs/${controllerRun}/attempts/1`
          ) {
            output = JSON.stringify({
              ...run(1, 'completed', 'success'),
              created_at: producerCreatedAt,
              head_sha: producerHead,
            });
          } else if (
            endpoint ===
            `repos/${repo}/actions/runs/${controllerRun}/attempts/1/jobs?per_page=100`
          ) {
            output = JSON.stringify({
              total_count: producerJobs.length,
              jobs: producerJobs,
            });
          } else if (
            endpoint === `repos/${repo}/compare/${sha}...${producerHead}`
          ) {
            output = JSON.stringify(comparison);
          } else if (
            endpoint ===
            `repos/${repo}/compare/${producerHead}...${successorSha}`
          ) {
            output = JSON.stringify(successorComparison);
          } else if (
            endpoint ===
            `repos/${repo}/actions/workflows/${workflowId}/runs?branch=main&per_page=30`
          ) {
            output = JSON.stringify({
              total_count: supersede ? 1 : 0,
              workflow_runs: supersede
                ? [
                    {
                      ...run(1, 'in_progress', null),
                      id: 789,
                      head_sha: successorSha,
                      created_at: '2026-09-10T02:23:47Z',
                    },
                  ]
                : [],
            });
          } else {
            throw new Error(`unexpected endpoint ${endpoint}`);
          }
        } else {
          throw new Error(`unexpected command ${command}`);
        }
        return { status: 0, stdout: output, stderr: '' };
      });
      const argv = process.argv;
      const output = vi
        .spyOn(process.stdout, 'write')
        .mockImplementation(() => true);
      try {
        process.argv = [
          process.execPath,
          resolve(
            testDir,
            '../../../../../.github/scripts/production-marker-state.mjs'
          ),
          '--sha',
          sha,
          '--repo',
          repo,
          '--controller-workflow-id',
          String(workflowId),
          '--producer-run-id',
          String(controllerRun),
          '--producer-attempt',
          '1',
        ];
        vi.resetModules();
        await import(
          '../../../../../.github/scripts/production-marker-state.mjs'
        );
        return {
          result: JSON.parse(String(output.mock.calls.at(-1)?.[0])),
          calls,
        };
      } finally {
        process.argv = argv;
        output.mockRestore();
        processRunner.mockReset();
      }
    }

    it.each([
      { comparison: { status: 'ahead', behind_by: 0 }, coalesced: true },
      {
        comparison: { status: 'diverged', behind_by: 1 },
        coalesced: undefined,
      },
      { comparison: { status: 'ahead', behind_by: 1 }, coalesced: undefined },
      { comparison: null, coalesced: undefined },
    ])(
      'binds the activation attempt only with forward evidence: $comparison',
      async ({ comparison, coalesced }) => {
        const head = 'c'.repeat(40);
        const jobs = coalescedJobs.map(entry => ({ ...entry, head_sha: head }));
        const { result } = await runCliWithProducerEvidence(
          false,
          jobs,
          sha,
          head,
          comparison
        );
        expect(result.state).toBe('none');
        expect(result.coalesced).toBe(coalesced);
      }
    );

    it('keeps an early no-op unverified even with a same-SHA successor', async () => {
      const { result } = await runCliWithProducerEvidence(
        true,
        earlyCoalescedJobs(),
        sha
      );
      expect(result).toMatchObject({
        state: 'none',
        reason: 'no_marker',
        coalesced: true,
      });
      expect(result.supersededBy).toBeUndefined();
      expect(result.deploymentId).toBeUndefined();
    });

    it('does not classify an early producer with jobs from another attempt', async () => {
      const jobs = earlyCoalescedJobs().map(entry => ({
        ...entry,
        run_attempt: 2,
      }));
      const { result } = await runCliWithProducerEvidence(false, jobs);
      expect(result).toMatchObject({ state: 'none', reason: 'no_marker' });
      expect(result.coalesced).toBeUndefined();
    });

    it('marks a coalesced producer superseded by a newer in-flight run', async () => {
      const { result } = await runCliWithProducerEvidence(true);
      expect(result).toMatchObject({
        state: 'none',
        reason: 'no_marker',
        coalesced: true,
        supersededBy: {
          run: 789,
          sha: 'b'.repeat(40),
          createdAt: '2026-09-10T02:23:47Z',
        },
      });
    });

    it('refuses supersession by a newer controller on divergent history', async () => {
      const { result } = await runCliWithProducerEvidence(
        true,
        coalescedJobs,
        'b'.repeat(40),
        sha,
        null,
        { status: 'diverged', behind_by: 1 }
      );
      expect(result.coalesced).toBe(true);
      expect(result.supersededBy).toBeUndefined();
    });

    it('marks coalescence without supersession evidence when nothing newer succeeded', async () => {
      const { result, calls } = await runCliWithProducerEvidence(false);
      expect(result).toMatchObject({
        state: 'none',
        reason: 'no_marker',
        coalesced: true,
      });
      expect(result.supersededBy).toBeUndefined();
      expect(
        calls.every(
          call => call.startsWith('gh api repos/') || call.startsWith('unzip ')
        )
      ).toBe(true);
    });
  });

  // R1 characterization for the release-lease split (fleet/release-lease-split-design.md).
  // These pin TODAY's behavior so the classifier rewrite (verification run as the
  // authority, a promoted SHA is never `none`) shows up as an intentional diff, not
  // an accident. Each case names the hazard the adversarial review found; the R1
  // change flips the cases marked FLIPS in R1 and keeps the rest.
}
