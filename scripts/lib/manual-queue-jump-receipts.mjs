// api-budget: github-app-core 200/hr - daily receipt listing plus workflow and archive reads for observed queue jumps
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { resolve } from 'node:path';
import { MANUAL_JUMP_RECEIPT } from './manual-queue-jumps.mjs';

export async function collectManualJumpReceipts(repository) {
  const directory = mkdtempSync(resolve(tmpdir(), 'shipping-slo-jumps-'));
  try {
    const { runGh, ghStdoutBytes } = await import(
      '../../packages/api-client/gh.ts'
    );
    const read = async args => {
      const result = await runGh(args, {
        priority: 'report',
        maxAttempts: 1,
        maxWaitMs: 0,
      });
      if (result.code !== 0) throw new Error('GitHub artifact lookup failed');
      return result.stdout;
    };
    const endpoint = `repos/${repository}/actions/artifacts?name=${MANUAL_JUMP_RECEIPT}&per_page=100`;
    const cutoff = Date.now() - 48 * 3_600_000;
    const archive = resolve(directory, 'receipt.zip');
    const pages = JSON.parse(
      await read(['api', endpoint, '--paginate', '--slurp'])
    );
    const receipts = [];
    for (const artifact of pages.flatMap(page => page.artifacts)) {
      if (artifact.expired || Date.parse(artifact.created_at) < cutoff)
        continue;
      const runId = artifact.workflow_run?.id;
      if (!runId) continue;
      const run = JSON.parse(
        await read(['api', `repos/${repository}/actions/runs/${runId}`])
      );
      if (
        run.path !== '.github/workflows/merge-queue-green-enroll.yml' ||
        ![
          'push',
          'workflow_dispatch',
          'pull_request_target',
          'workflow_run',
        ].includes(run.event) ||
        run.head_repository?.full_name !== repository
      )
        continue;
      const args = [
        'api',
        `repos/${repository}/actions/artifacts/${artifact.id}/zip`,
      ];
      writeFileSync(archive, ghStdoutBytes(await read(args), args));
      const json = execFileSync(
        'unzip',
        ['-p', archive, `${MANUAL_JUMP_RECEIPT}.json`],
        { encoding: 'utf8', maxBuffer: 1_048_576, timeout: 5_000 }
      );
      const receipt = JSON.parse(json);
      if (
        !Number.isFinite(Date.parse(receipt.observedAt)) ||
        !Array.isArray(receipt.jumps) ||
        receipt.jumps.some(
          jump => typeof jump?.entryId !== 'string' || !jump.entryId
        )
      )
        throw new Error(
          `Invalid manual queue jump receipt artifact ${artifact.id}`
        );
      receipts.push(receipt);
    }
    return receipts;
  } catch (error) {
    console.warn(
      `[shipping-slo] manual queue jump receipts unavailable: ${error.message}`
    );
    return null;
  } finally {
    rmSync(directory, { recursive: true, force: true });
  }
}
